import React from 'react'
import { BookOpen, GitBranch, NotebookPen, LoaderCircle } from 'lucide-react'
import { Btn, useApp } from './ui'
import { text } from './entries'
import { citationInfo, textPageLabel } from './chat-context'
import { splitSelection } from './selection-pages'
import { CompareContent } from './Compare'
import { CitedText } from './CitedText'
// Draft and streaming updates can be frequent. A completed turn only depends
// on its own evidence, the language, and whether branching is allowed.
export const ChatTurn = React.memo(function ChatTurn({ m, question, i, latest, pageCount, busy, actions }) {
  const { t } = useApp()
  const { cites, outside, context } = citationInfo(m, pageCount)
  function returnToEvidence() {
    const e = m.evidence
    const y = Array.isArray(e.rects)
      ? e.rects.find((r) => r?.page === m.page && Number.isFinite(r.y))?.y
      : null
    const top = y ?? e.y
    const local = splitSelection(e, context)?.[context.indexOf(m.page)]
    const phrase =
      local ?? (context.length > 1 || e.derived ? text(e.source) : text(e.source) || text(e.text))
    actions.current.go(m.page, Number.isFinite(top) ? Math.min(1, Math.max(0, top)) : 0, true, phrase)
  }
  return (
    <div className={'turn ' + m.role} data-turn={i} tabIndex={-1}>
      <small>
        {m.role === 'user'
          ? t('我', 'You')
          : t('模型解释，请核对出处', 'Model interpretation · verify sources')}
      </small>
      {m.role === 'user' && m.scope === 'readable' && <small>{textPageLabel(m, pageCount, t)}</small>}
      {m.role === 'assistant' && m.partial && (
        <div className="pa-reading">
          {busy && latest ? (
            <>
              <LoaderCircle size={13} className="pa-spin" />
              {m.content ? t('正在回答', 'Responding') : t('正在阅读所选材料…', 'Reading the source…')}
            </>
          ) : (
            t('回答未完成', 'Incomplete response')
          )}
        </div>
      )}
      {m.role === 'user' && m.evidence?.noSource && (
        <small>
          {t('查词结果，无论文出处', 'Lookup without a paper source')} ·{' '}
          {text(m.evidence.text).slice(0, 125)}
        </small>
      )}
      {m.role === 'user' && !m.evidence?.noSource && text(m.evidence?.text) && (
        <button className="saved-evidence" onClick={returnToEvidence}>
          {typeof m.evidence.image === 'string' && m.evidence.image.startsWith('data:image/') ? (
            <img src={m.evidence.image} alt={t('引用图表', 'Source figure')} />
          ) : (
            <BookOpen size={14} />
          )}
          <span>
            {context.length > 1
              ? 'pp. ' + context.slice(0, 6).join(', ') + (context.length > 6 ? '…' : '')
              : 'p. ' + m.page}{' '}
            · {text(m.evidence.text).slice(0, 125)}
          </span>
        </button>
      )}
      {m.scope === 'compare' ? (
        <CompareContent message={m} />
      ) : (
        <CitedText message={m} question={question} count={pageCount} cites={cites} actions={actions} />
      )}
      {m.role === 'assistant' && m.content && !m.partial && (
        <>
          {outside.size > 0 && (
            <small role="note">
              {t(
                '有页码不在提问材料中，请核对原文',
                'Some cited pages were outside the question context. Check the paper.',
              )}
            </small>
          )}
          <div className="pa-turn-action">
            <Btn icon={NotebookPen} onClick={() => actions.current.keep([m])}>
              {t('采纳到便笺', 'Keep in notes')}
            </Btn>
            <Btn
              icon={GitBranch}
              disabled={!!busy}
              label={t('从这里分支', 'Branch here')}
              onClick={() => actions.current.branch(i)}
            />
            {m.model && <small>{[text(m.model), text(m.effort)].filter(Boolean).join(' · ')}</small>}
          </div>
        </>
      )}
    </div>
  )
})

// Keep the entire log available to selection, assistive technology and the
// discussion index. Rows are immutable. A streaming delta replaces only its
// final answer, so skip creating elements for unchanged runs of prior turns.
const size = 32
const TurnGroup = React.memo(
  function TurnGroup({ rows, start, previous, end, pageCount, busy, actions }) {
    return rows.map((m, i) => (
      <ChatTurn
        key={start + i}
        m={m}
        question={m.role === 'assistant' ? (i ? rows[i - 1] : previous) : undefined}
        i={start + i}
        latest={end && i === rows.length - 1}
        pageCount={pageCount}
        busy={busy}
        actions={actions}
      />
    ))
  },
  (a, b) =>
    a.start === b.start &&
    a.previous === b.previous &&
    a.end === b.end &&
    a.pageCount === b.pageCount &&
    a.busy === b.busy &&
    a.actions === b.actions &&
    a.rows.length === b.rows.length &&
    a.rows.every((m, i) => m === b.rows[i]),
)

export const Transcript = React.memo(function Transcript({ messages, ...props }) {
  const groups = []
  for (let start = 0; start < messages.length; start += size)
    groups.push(
      <TurnGroup
        {...props}
        key={start}
        start={start}
        previous={messages[start - 1]}
        end={start + size >= messages.length}
        rows={messages.slice(start, start + size)}
      />,
    )
  return groups
})
