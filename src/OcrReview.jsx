import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Quote } from 'lucide-react'
import { call, Btn, useApp } from './ui'
import { ocr } from './Pdf'
import './ocr-review.css'

// The recognized page, native text and currently visible page may differ.
// Keep an unconfirmed result local to its source until the user adopts it.
export function usePageRecognition({ pdf, id, page, pages, data, update, panel, drawer, show }) {
  const { t, toast } = useApp()
  const [pending, work] = useState(0),
    [saving, save] = useState(false)
  const [previews, set] = useState(new Map())
  const active = useRef(),
    latest = useRef()
  const current = pages[page - 1]
  const preview = previews.get(page)
  useLayoutEffect(() => {
    if (latest.current?.page !== page && drawer === 'ocr') show('')
    latest.current = { page, panel, drawer }
  }, [page, panel, drawer])
  useEffect(
    () => () => {
      active.current?.current?.terminate()
      active.current = null
    },
    [pdf],
  )
  function remember(num, candidate) {
    set((prev) => {
      const next = new Map(prev)
      if (candidate) next.set(num, candidate)
      else next.delete(num)
      return next
    })
  }
  async function commit(expected, action, result) {
    const num = expected.num
    save(true)
    try {
      const next = await call('ocr.index', { paper: id, num, expected, action, result })
      data.current.pages[num - 1] = next
      update((items) => items.map((p, i) => (i === num - 1 ? next : p)))
      remember(num, null)
      return true
    } catch (e) {
      toast(e)
      return false
    } finally {
      save(false)
    }
  }
  async function recognize() {
    if (!current || active.current || saving) return
    const task = { current: null }
    active.current = task
    work(page)
    try {
      const result = await ocr(pdf, page, task)
      if (active.current !== task) return
      if (!result.text.trim()) throw Error(t('没有识别到文字', 'No text detected'))
      if (current.body.trim() || current.ocrVersion) remember(page, { expected: current, result })
      else if (!(await commit(current, 'empty', result))) return
      if (active.current !== task) return
      const screen = latest.current
      if (screen.page === page && screen.panel === panel && screen.drawer === drawer) show('ocr')
      else
        toast(
          t(
            '第 ' + page + ' 页识别完成，可在原页的阅读工具中查看。',
            'OCR complete on p. ' + page + '. Review in that page’s reading tools.',
          ),
        )
    } catch (e) {
      if (active.current === task && e.name !== 'AbortError') toast(e)
    } finally {
      if (active.current === task) {
        active.current = null
        work(0)
      }
    }
  }
  const canReview = !!(preview || current?.ocrVersion || Number.isFinite(current?.confidence))
  function command() {
    if (saving) return
    if (active.current) {
      active.current.current?.terminate()
      active.current = null
      work(0)
    } else if (canReview) show('ocr')
    else recognize()
  }
  return {
    pending,
    saving,
    current,
    preview,
    command,
    canReview,
    recognize,
    discard: () => {
      remember(page, null)
      show('')
    },
    accept: () => commit(preview.expected, 'accept', preview.result),
    swap: () => commit(current, 'switch'),
    label: pending
      ? t('停止识别', 'Stop OCR')
      : canReview
        ? t('查看识别结果', 'Review OCR')
        : t('识别本页文字', 'OCR this page'),
  }
}

export function OcrReview({ scan, quote }) {
  const { t } = useApp()
  const { current, preview, saving, pending } = scan
  const text = useRef()
  if (!current) return null
  const body = preview?.result.text ?? current.body
  const confidence = preview?.result.confidence ?? current.confidence
  const recognized = !!preview || current.ocrActive || Number.isFinite(current.confidence)
  const busy = saving || !!pending
  function keepQuote() {
    const selection = window.getSelection()
    const selected =
      selection?.rangeCount &&
      text.current.contains(selection.anchorNode) &&
      text.current.contains(selection.focusNode) &&
      selection.toString().trim()
    const excerpt = selected || body.trim()
    quote({
      page: current.num,
      source: excerpt,
      text: (recognized ? t('文字识别 · ', 'OCR · ') : '') + excerpt,
    })
  }
  return (
    <section className="ocr-review" aria-busy={busy}>
      <div className="row wrap">
        <b>p. {current.num}</b>
        <span>{preview ? t('识别预览', 'OCR preview') : t('当前检索文本', 'Current search text')}</span>
      </div>
      {Number.isFinite(confidence) && (
        <small>
          {t('识别置信度', 'OCR confidence')} {Math.round(confidence)} / 100
        </small>
      )}
      <p className="ocr-hint">
        {preview
          ? t(
              '原检索文本仍在使用。请对照原页核对数字和公式。',
              'The current text is still in use. Check numbers and equations against the page.',
            )
          : recognized
            ? t(
                '请核对原图中的数字和公式。切换检索文本不会改动 PDF。',
                'Check numbers and equations against the image. Switching search text leaves the PDF intact.',
              )
            : t('PDF 原件保持不变。', 'The original PDF stays intact.')}
      </p>
      {preview && (
        <details>
          <summary>{t('对照当前文本', 'Compare current text')}</summary>
          <p>{current.body || t('此页没有文字', 'No text on this page')}</p>
        </details>
      )}
      <div className="row wrap">
        {preview ? (
          <>
            <Btn className="primary" disabled={busy} onClick={scan.accept}>
              {t('用于检索', 'Use for search')}
            </Btn>
            <Btn onClick={scan.discard} disabled={busy}>
              {t('放弃预览', 'Discard preview')}
            </Btn>
          </>
        ) : (
          <>
            {current.ocrVersion && (
              <Btn className="secondary" disabled={busy} onClick={scan.swap}>
                {current.ocrActive
                  ? t('恢复原索引', 'Restore original index')
                  : t('改用识别结果', 'Use recognized text')}
              </Btn>
            )}
            <Btn disabled={busy} onClick={scan.recognize}>
              {t('重新识别', 'Run OCR again')}
            </Btn>
          </>
        )}
      </div>
      {!!body.trim() && (
        <>
          <p ref={text} className="ocr-excerpt">
            {body}
          </p>
          <Btn
            icon={Quote}
            className="secondary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={keepQuote}
          >
            {t('引用选段或本页', 'Quote selection or page')}
          </Btn>
        </>
      )}
    </section>
  )
}
