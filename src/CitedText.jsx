import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight } from 'lucide-react'
import { useReading } from './reading-context'
import { Modal, useApp } from './ui'
import { numericSources, numericTokens } from './numeric-sources'
import './numeric-sources.css'

// Keep page subscriptions and index lookups out of the transcript. A scroll
// or OCR update only needs to affect the actively inspected passage.
function NumberSources({ message, question, value, close }) {
  const { t } = useApp()
  const { pages, go } = useReading()
  const { hits, unavailable, truncated } = React.useMemo(
    () => numericSources(message, question, pages, value),
    [message, question, pages, value],
  )
  const selection = message.scope === 'selection'
  return createPortal(
    <Modal title={t('核对 ', 'Check ') + value} close={close}>
      <div className="number-sources">
        <p>
          {selection
            ? t('在提问时的原文选段中查找。', 'Searching the original selection. ')
            : t('在回答所引页的当前索引中查找。', 'Searching the current text of the cited pages. ')}
          {t(
            '相同数字可能来自不同的行列，请对照原文和单位。',
            'The same value can belong to a different row or column. Check the original and its units.',
          )}
        </p>
        {unavailable && <p>{t('部分原文暂时无法读取。', 'Some source text is unavailable.')}</p>}
        {hits.map((hit, i) => (
          <button
            key={i}
            onClick={() => {
              close()
              go(hit.page, hit.y ?? 0, true, hit.block >= 0 ? hit.match : '', hit.block, true)
            }}
          >
            <span>
              p. {hit.page} <ArrowUpRight size={14} />
            </span>
            <span>
              {hit.cell && (
                <small className="source-cell">
                  {t('推测位置', 'Likely location')} · <bdi>{hit.cell.caption}</bdi>
                  {' / '}<bdi>{hit.cell.row}</bdi>
                  {' / '}<bdi>{hit.cell.column}</bdi>
                </small>
              )}
              {hit.before}
              <mark>{hit.match}</mark>
              {hit.after}
            </span>
          </button>
        ))}
        {!hits.length && (
          <p>
            {t(
              '可检索文字中未找到相同写法。数值可能经过计算、换算或取整，也可能只在图片中。',
              'No matching text found. The number may be calculated, converted, rounded or only visible in an image.',
            )}
          </p>
        )}
        {truncated && <p>{t('仅查找和展示部分内容。', 'Search or results limited to a subset.')}</p>}
      </div>
    </Modal>,
    document.body,
  )
}

// Keep the answer and its copied text intact. The only additions are
// links at existing page labels and at the first mention of each value.
export function CitedText({ message, question, cites, count, actions }) {
  const { t } = useApp()
  const [lookup, set] = useState(null)
  const content = String(message.content)
  const links = []
  if (cites.size && !message.partial && message.role === 'assistant') {
    for (const token of numericTokens(message, question, count)) links.push({ ...token, number: true })
  }
  for (const match of content.matchAll(/\[p\.\s*(\d+)\]/g)) {
    const page = Number(match[1])
    if (cites.has(page)) links.push({ start: match.index, end: match.index + match[0].length, page })
  }
  const pieces = []
  let cursor = 0
  for (const { start, end, number, page } of links.sort((a, b) => a.start - b.start)) {
    if (start < cursor) continue
    const value = content.slice(start, end)
    if (start > cursor) pieces.push(content.slice(cursor, start))
    pieces.push(
      number ? (
        <button
          key={start}
          className="source-number"
          title={t('在引文中核对 ', 'Find in source · ') + value}
          aria-haspopup="dialog"
          onClick={() => set({ message, value })}
        >
          {value}
        </button>
      ) : (
        <button key={start} className="cite" onClick={() => actions.current.go(page)}>
          {value}
        </button>
      ),
    )
    cursor = end
  }
  pieces.push(content.slice(cursor))
  return (
    <div>
      {pieces}
      {lookup?.message === message && (
        <NumberSources message={message} question={question} value={lookup.value} close={() => set(null)} />
      )}
    </div>
  )
}
