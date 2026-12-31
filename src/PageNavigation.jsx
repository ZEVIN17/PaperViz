import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Btn, useApp } from './ui'
import { pageLabels, destinationFor } from './page-labels'

export function PageNavigation({ pdf, pages, page, go }) {
  const { t, toast } = useApp()
  const field = useRef()
  const [catalog, setCatalog] = useState()
  useEffect(() => {
    if (!pdf) return
    let active = true
    pdf
      .getPageLabels()
      .then((labels) => {
        if (active && labels) setCatalog({ pdf, labels })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [pdf])
  const index = useMemo(
    () => pageLabels(pages, catalog?.pdf === pdf ? catalog?.labels : null),
    [pdf, catalog, pages],
  )
  const folio = index?.labels[page - 1]
  const term = index?.inferred ? t('推测页码', 'Inferred') : t('页码标签', 'Label')
  const hint = index
    ? t(
        '数字优先跳到 PDF 页。输入 # 加页码标签可按标签查找。',
        'Numbers prefer PDF pages. Prefix a label with # to use it instead.',
      )
    : undefined
  function submit(e) {
    const input = e.currentTarget
    const text = input.value.trim()
    input.value = page
    if (!text || text === String(page)) return
    const destination = destinationFor(text, pages.length, index)
    if (!destination) {
      toast(
        t(
          '找不到唯一的页码，请核对 PDF 页序或标签。',
          'Page unavailable or ambiguous. Check the PDF page or label.',
        ),
      )
    } else if (destination !== page) go(destination)
  }
  return (
    <div className="row pageNav">
      <Btn
        icon={ChevronLeft}
        disabled={page <= 1}
        label={t('上一页', 'Previous page')}
        onClick={() => go(page - 1)}
      />
      <input
        key={page}
        ref={field}
        aria-label={t('页码', 'Page')}
        aria-description={hint}
        title={hint}
        inputMode={index ? 'text' : 'numeric'}
        defaultValue={page}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.value = page
            e.currentTarget.blur()
          } else if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={submit}
      />
      <span className="page-total">/ {pdf?.numPages || '–'}</span>
      <Btn
        icon={ChevronRight}
        disabled={page >= pages.length}
        label={t('下一页', 'Next page')}
        onClick={() => go(page + 1)}
      />
      {folio && folio !== String(page) && (
        <button
          className="page-folio"
          title={hint}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const input = field.current
            input.value = '#' + folio
            input.focus()
            input.setSelectionRange(1, input.value.length)
          }}
        >
          <span>
            {term} {folio}
          </span>
        </button>
      )}
      {index && (
        <span className="page-how">
          {folio && (
            <b>
              {term} {folio}
            </b>
          )}
          {hint}
        </span>
      )}
    </div>
  )
}
