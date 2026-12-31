import React, { useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, ChevronRight, MessagesSquare, NotebookPen } from 'lucide-react'
import { readerTarget } from './entries'
import { Btn, Modal, call, useApp } from './ui'

export function Revisit({ book, close, enter }) {
  const { t, lang, labels } = useApp()
  const [data, show] = useState(null)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [attempt, retry] = useState(0)
  const active = useRef(false)
  const m = book.metadata
  const anchor = m.anchor?.page === m.page && m.anchor?.text
  const missing = t('记录已变更，请刷新后再试。', 'This item changed. Refresh to try again.')
  useLayoutEffect(() => {
    let live = true
    active.current = true
    call('revisit', { paper: book.id })
      .then((d) => {
        if (live) d ? show(d) : fail(missing)
      })
      .catch((e) => live && fail(e.message))
    return () => {
      active.current = live = false
    }
  }, [book.id, attempt])
  async function visit(entry) {
    wait(true)
    try {
      const [doc, current] = await Promise.all([
        call('open', { id: book.id }),
        entry &&
          call('revisit', {
            paper: book.id,
            entry: { owner: entry.owner, kind: entry.kind, id: entry.id },
          }),
      ])
      if (!active.current) return
      if (!doc || doc.deleted || (entry && !current)) throw Error(missing)
      if (!entry) return enter(doc)
      enter(...readerTarget(doc, current))
    } catch (e) {
      if (active.current) {
        wait(false)
        fail(e.message)
      }
    }
  }
  function gist(row) {
    const note = row.kind === 'note'
    const Icon = note ? NotebookPen : MessagesSquare
    const label = note
      ? row.owner === book.id
        ? t('便笺', 'Note')
        : t('跨篇便笺', 'Linked note')
      : {
          incomplete: t('回答中断', 'Interrupted'),
          draft: t('有草稿', 'Draft'),
          unsent: t('尚未发送', 'Unsent'),
        }[row.resume] || t('会话', 'Chat')
    const heading =
      row.title ||
      row.excerpt ||
      (note ? t('无标题便笺', 'Untitled note') : t('继续撰写问题', 'Continue writing'))
    const date = new Date(row.at)
    return (
      <button
        key={row.kind + '/' + row.owner + '/' + row.id}
        disabled={busy}
        onClick={() => visit(row)}
        data-kind={row.kind}
      >
        <Icon size={18} />
        <span>
          <small>
            {label}
            {row.page &&
              (row.draftAt && row.resume === 'incomplete'
                ? t(' · 草稿', ' · Draft')
                : row.priorOnly
                  ? t(' · 上一问', ' · Last question')
                  : '')}
            {row.page ? ' · p. ' + row.page : ''}
            {row.at > 0 &&
              Number.isFinite(+date) &&
              ' · ' + date.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en', { dateStyle: 'medium' })}
          </small>
          <b>{heading}</b>
          {row.excerpt && row.excerpt !== heading && <span>{row.excerpt}</span>}
        </span>
        <ChevronRight size={16} />
      </button>
    )
  }
  return (
    <Modal title={t('研究回顾', 'Research recap')} close={close}>
      <div className="recap">
        <button disabled={busy} onClick={() => visit()}>
          <BookOpen size={18} />
          <span>
            <small>
              {m.page ? t('继续阅读', 'Resume reading') + ' · p. ' + m.page : t('打开论文', 'Open paper')}
            </small>
            <b>{labels.heading(book)}</b>
            {anchor && <span>{anchor}</span>}
          </span>
          <ChevronRight size={16} />
        </button>
        {error ? (
          <div role="alert" className="warn">
            {error}
            <Btn
              onClick={() => {
                fail('')
                show(null)
                retry(attempt + 1)
              }}
            >
              {t('刷新', 'Refresh')}
            </Btn>
          </div>
        ) : !data ? (
          <p role="status">{t('正在读取本机记录…', 'Reading local history…')}</p>
        ) : !data.chat.length && !data.note.length ? (
          <p>
            {t(
              '在这篇论文里提问或记便笺，下次可以从这里继续。',
              'Questions and notes from this paper will appear here.',
            )}
          </p>
        ) : (
          <>
            {data.chat.map(gist)}
            {data.note.map(gist)}
            <p>
              {t('仅列出近期记录，未完成的会话优先。', 'Recent items only. Unfinished chats come first.')}
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}
