import React, { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Btn, Modal, call, useApp } from './ui'
import './agent-draft.css'

// Quotes and interpretations remain distinguishable after export. Only
// the verified quotation can create a page link or a paper association.
function turns(draft, t, quoteOnly) {
  const result = []
  if (draft.source) {
    const { page, text } = draft.source
    result.push({ page, source: text, text: t('原文 · ', 'Source · ') + text })
  }
  if (quoteOnly) return result
  const label = draft.stale
    ? t('外部草稿（来源已变更） · ', 'Agent draft (source changed) · ')
    : t('外部草稿 · ', 'Agent draft · ')
  result.push({ noSource: true, text: label + draft.body })
  return result
}

function unchanged(a, b) {
  return (
    b &&
    a.created === b.created &&
    a.body === b.body &&
    a.stale === b.stale &&
    a.source?.page === b.source?.page &&
    a.source?.text === b.source?.text
  )
}

// Mounted only in a visible note. The parent keys this review by both
// paper and destination, so a response in flight cannot switch editors.
export function AgentDraft({ paper, insert, go, isCurrent, destination }) {
  const { t, toast } = useApp()
  const [queue, setQueue] = useState([])
  const [chosen, choose] = useState()
  const [excerpt, Preview] = useState(null)
  const [busy, wait] = useState(false)
  const mounted = useRef(false)
  const locked = useRef(false)
  const version = useRef(0)

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function refresh() {
    const request = ++version.current
    const rows = await call('drafts', { paper })
    if (mounted.current && request === version.current) {
      setQueue(rows)
      Preview((prior) => (rows.some((row) => row.id === prior?.id) ? prior : null))
      // An arriving proposal must not replace the one under the pointer.
      choose((id) => (rows.some((row) => row.id === id) ? id : rows[0]?.id))
    }
    return rows
  }
  useEffect(() => {
    const load = () => refresh().catch(toast)
    const off = window.pv.watch((event) => {
      if (event.type === 'agent-draft' && event.paper === paper) load()
    })
    load()
    return off
  }, [paper])

  const index = queue.findIndex((d) => d.id === chosen)
  const draft = queue[index]
  if (!draft) return null
  const { source, stale } = draft
  async function review(action, expected = draft) {
    if (locked.current) return
    locked.current = true
    wait(true)
    try {
      // A local re-index, restore or dismissal can invalidate the displayed
      // citation. Never silently downgrade an acceptance to plain text.
      const current = (await refresh()).find((row) => row.id === expected.id)
      if (!mounted.current || !isCurrent()) return
      if (!unchanged(expected, current)) {
        toast(t('草稿或来源已更新，请重新核对。', 'Draft or source changed. Review it again.'))
        return
      }
      if (action === 'open') return go(source.page, 0, true, source.text)
      if (action === 'excerpt' && !current.source) return
      if (action === 'accept' || action === 'excerpt')
        await insert({ turns: turns(current, t, action === 'excerpt') }, current)
      else await call('dismiss', { paper, id: expected.id })
      if (mounted.current) await refresh()
    } catch (e) {
      toast(e)
      if (mounted.current) await refresh().catch(toast)
    } finally {
      locked.current = false
      if (mounted.current) {
        wait(false)
        Preview(null)
      }
    }
  }
  return (
    <aside className="draft agent-draft" aria-label={t('外部草稿', 'Agent draft')}>
      <div className="row wrap">
        <strong>{t('待采纳草稿', 'Pending draft')}</strong>
        {source && (
          <Btn disabled={busy} onClick={() => review('open')}>
            {t('查看原文', 'View source')} · p. {source.page}
          </Btn>
        )}
        <span className="grow" />
        {queue.length > 1 && (
          <div className="agent-paging">
            <Btn
              icon={ChevronLeft}
              disabled={busy || index === 0}
              label={t('上份草稿', 'Previous draft')}
              onClick={() => choose(queue[index - 1].id)}
            />
            <small aria-live="polite">
              {index + 1} / {queue.length}
            </small>
            <Btn
              icon={ChevronRight}
              disabled={busy || index === queue.length - 1}
              label={t('下份草稿', 'Next draft')}
              onClick={() => choose(queue[index + 1].id)}
            />
          </div>
        )}
      </div>
      <div
        key={draft.id}
        className="agent-proposal scroll"
        role="region"
        aria-label={t('草稿内容', 'Draft text')}
        tabIndex={0}
      >
        {source && <blockquote>{source.text}</blockquote>}
        {stale && (
          <small role="alert">
            {t('原文已变更，无法核实出处。', 'The source has changed. Its link cannot be verified.')}
          </small>
        )}
        {!stale && !source && (
          <small>{t('无引文，采纳后不附页码。', 'No source supplied. Saved without a page link.')}</small>
        )}
        <p>{draft.body}</p>
      </div>
      <div
        className="row wrap"
        onKeyDown={(event) => {
          if (event.repeat && event.key === 'Enter') event.preventDefault()
        }}
      >
        <Btn className="secondary" disabled={busy} onClick={(e) => e.detail < 2 && review('accept')}>
          {stale ? t('仅采纳文字', 'Accept without link') : t('采纳草稿', 'Accept draft')}
        </Btn>
        {source && (
          <Btn disabled={busy} onClick={() => Preview(draft)}>
            {t('只摘原文…', 'Keep quote only…')}
          </Btn>
        )}
        <Btn disabled={busy} onClick={(e) => e.detail < 2 && review('dismiss')}>
          {t('忽略', 'Dismiss')}
        </Btn>
      </div>
      {excerpt?.id === draft.id && (
        <Modal
          title={t('只保留这段引文？', 'Keep just this quote?')}
          close={() => {
            if (!locked.current) Preview(null)
          }}
        >
          <div className="agent-quote-preview">
            <small>
              {destination} · p. {excerpt.source.page}
            </small>
            <blockquote className="scroll">{excerpt.source.text}</blockquote>
            <p>
              {t(
                '便笺将只加入原文和页码链接。这份草稿的解读会被丢弃。',
                'Only the quote and its page link will be added to the note. The interpretation in this draft will be discarded.',
              )}
            </p>
            <div className="row">
              <span className="grow" />
              <Btn disabled={busy} onClick={() => Preview(null)}>
                {t('取消', 'Cancel')}
              </Btn>
              <Btn disabled={busy} className="primary" onClick={() => review('excerpt', excerpt)}>
                {t('只保留引文', 'Keep quote only')}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </aside>
  )
}
