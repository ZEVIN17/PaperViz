import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, ListTree } from 'lucide-react'
import { Modal, Btn, useApp } from './ui'
import { snippet, text } from './entries'
import { citationInfo } from './chat-context'
import './discussion.css'

// This is a local extractive index. Keep the original message position even
// if an imported turn is incomplete. Never use a draft as a previous question.
function Outline({ messages, count, jump, close }) {
  const { t } = useApp()
  const [query, change] = useState('')
  const [limit, show] = useState(24)
  const list = useRef()
  const input = useRef()
  const q = query.trim().toLocaleLowerCase()
  const turns = useMemo(() => {
    let n = 0
    const rows = []
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i]
      if (m.role !== 'user') continue
      n++
      const a = messages[i + 1]?.role === 'assistant' ? messages[i + 1] : null
      const question = text(m.content)
      const answer = text(a?.content)
      if (q && !question.toLocaleLowerCase().includes(q) && !answer.toLocaleLowerCase().includes(q))
        continue
      rows.push({ i, n, m, a, question, answer })
    }
    return rows.reverse()
  }, [messages, q])
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])
  return (
    <Modal title={t('回看讨论', 'Review discussion')} close={close}>
      <div className="pv-discussion">
        <div className="search">
          <Search size={17} />
          <input
            ref={input}
            type="search"
            aria-label={t('查找本次讨论', 'Search this discussion')}
            placeholder={t('查找问题或回答…', 'Find a question or answer…')}
            value={query}
            onChange={(e) => {
              change(e.target.value)
              show(24)
              list.current.scrollTop = 0
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && turns.length) {
                // Closing restores the trigger's focus synchronously. Default
                // activation would otherwise open the same dialog again.
                e.preventDefault()
                e.stopPropagation()
                jump(turns[0].i)
              }
            }}
          />
        </div>
        <small role="status">
          {turns.length
            ? t(
                turns.length + ' 轮 · 本地摘录，选择一轮查看原对话。',
                turns.length +
                  (turns.length === 1 ? ' turn' : ' turns') +
                  ' · Local excerpts. Choose a turn to see the exchange.',
              )
            : t('没有匹配内容。请尝试其他关键词。', 'No matches. Try a different word.')}
        </small>
        <div className="scroll" ref={list}>
          {turns.slice(0, limit).map(({ i, n, m, a, question, answer }) => {
            const cited = a && !a.partial ? [...citationInfo(a, count).cites] : []
            const selected = m.scope === 'selection' ? citationInfo(m, count).context : []
            const label = m.evidence?.noSource
              ? t('查词结果，无论文出处', 'Lookup without a paper source')
              : m.scope === 'compare'
                ? t('对照摘录', 'Compare sources')
                : cited.length
                  ? t('回答引用', 'Cited in answer') +
                    ' · p. ' +
                    cited.slice(0, 4).join(', ') +
                    (cited.length > 4 ? '…' : '')
                  : selected.length > 1
                    ? t('提问材料', 'Question context') +
                      ' · pp. ' +
                      selected.slice(0, 4).join(', ') +
                      (selected.length > 4 ? '…' : '')
                    : m.scope === 'whole'
                      ? t('全文文字', 'Full text')
                      : m.scope === 'related'
                        ? t('相关页', 'Related pages')
                        : m.page && m.page <= count
                          ? t('提问材料', 'Question context') + ' · p. ' + m.page
                          : ''
            return (
              <button className="pv-outline-turn" key={i} onClick={() => jump(i)}>
                <small>
                  <b>{t('第 ' + n + ' 轮', 'Turn ' + n)}</b>
                  {label && <span>{label}</span>}
                  {(!a || a.partial) && <span>{t('未完成', 'Incomplete')}</span>}
                </small>
                <strong>{snippet(question, q)}</strong>
                {answer && <span>AI · {snippet(answer, q)}</span>}
              </button>
            )
          })}
          {turns.length > limit && (
            <Btn onClick={() => show((v) => v + 24)}>{t('显示更早的讨论', 'Show earlier turns')}</Btn>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function Discussion({ messages, total, count, log }) {
  const { t } = useApp()
  const [open, toggle] = useState(false)
  function jump(index) {
    toggle(false)
    const node = log.current
    requestAnimationFrame(() => {
      if (!node?.isConnected || log.current !== node) return
      const row = node.querySelector('[data-turn="' + index + '"]')
      if (!row) return
      node.scrollTop += row.getBoundingClientRect().top - node.getBoundingClientRect().top - 10
      row.focus({ preventScroll: true })
    })
  }
  return (
    <>
      <Btn
        className="pv-recap"
        icon={ListTree}
        label={t('回看讨论', 'Review discussion')}
        onClick={() => toggle(true)}
      >
        {total} {t('轮', 'turns')}
      </Btn>
      {open && <Outline messages={messages} count={count} jump={jump} close={() => toggle(false)} />}
    </>
  )
}
