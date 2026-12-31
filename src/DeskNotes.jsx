import React, { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Btn, Modal, call, useApp } from './ui'
import { readerTarget } from './entries'
import './desk-notes.css'

function match(text, q) {
  const i = text.toLocaleLowerCase().indexOf(q.toLocaleLowerCase())
  if (i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

export default function DeskNotes({ q, folder, loose, close, enter }) {
  const { t, labels, lib } = useApp()
  const papers = React.useMemo(() => new Map(lib.papers.map((p) => [p.id, p])), [lib.papers])
  const [data, show] = useState()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [offset, move] = useState(0)
  const [attempt, retry] = useState(0)
  const request = useRef(0)
  const list = useRef(null)
  const scope = { q, folder: folder?.id, loose }
  const changed = t(
    '便笺或所属课题已变化，请刷新。',
    'The note or collection changed. Refresh to continue.',
  )
  useLayoutEffect(
    () => () => {
      request.current++
    },
    [],
  )
  useEffect(() => {
    const seq = ++request.current
    show(null)
    fail('')
    call('note.find', { ...scope, offset }).then(
      (rows) => {
        if (seq !== request.current) return
        if (!rows.items.length && offset) move(0)
        else show(rows)
      },
      (e) => {
        if (seq === request.current) fail(e.message)
      },
    )
  }, [q, folder?.id, loose, offset, attempt])
  useLayoutEffect(() => {
    if (list.current && data) {
      list.current.scrollTop = 0
      list.current.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [data])
  async function choose(row) {
    if (busy) return
    const seq = ++request.current
    wait(true)
    try {
      const { owner, id, version } = row
      const [doc, entry] = await Promise.all([
        call('open', { id: owner }),
        call('note.find', { ...scope, entry: { owner, id, version } }),
      ])
      if (seq !== request.current) return
      if (
        !entry ||
        !doc ||
        doc.deleted ||
        entry.owner !== doc.id ||
        entry.id !== id ||
        (folder ? doc.metadata.folder !== folder.id : loose && doc.metadata.folder)
      )
        throw Error(changed)
      const [book] = readerTarget(doc, entry)
      enter(book, entry.found ? { noteMatch: { owner, id, q } } : undefined)
    } catch (e) {
      if (seq === request.current) {
        wait(false)
        fail(e.message)
      }
    }
  }
  function step(e) {
    if (e.isComposing || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const next = e.key === 'ArrowUp' ? e.target.previousElementSibling : e.target.nextElementSibling
    next?.focus()
  }
  const name = folder?.name || (loose ? t('未归档', 'Unfiled') : t('整个书库', 'Library'))
  const query = q.trim().replace(/\s+/gu, ' ')
  return (
    <Modal title={t('查找便笺', 'Find notes')} close={close}>
      <div className="desk-note-context">
        <span title={name}>{name}</span>
        <b title={q}>“{query}”</b>
      </div>
      {error ? (
        <div className="warn" role="alert">
          <p>{error}</p>
          <Btn
            onClick={() => {
              fail('')
              show(null)
              move(0)
              retry(attempt + 1)
            }}
          >
            {t('刷新', 'Refresh')}
          </Btn>
        </div>
      ) : !data ? (
        <p role="status">{t('正在检索…', 'Searching…')}</p>
      ) : !data.count ? (
        <p role="status">
          {t(
            '没有匹配的便笺。已归档和已删除的内容可以在阅读器的「全部便笺」中查找。',
            'No matches. For archived or deleted items, open All notes in the reader.',
          )}
        </p>
      ) : (
        <>
          <div className="desk-note-list scroll" ref={list} onKeyDown={step} aria-busy={busy}>
            {data.items.map((row) => (
              <button
                key={row.owner + '/' + row.id}
                className="desk-note-hit"
                disabled={busy}
                onClick={() => choose(row)}
              >
                <span>
                  <small>
                    {papers.has(row.owner) ? labels.heading(papers.get(row.owner)) : row.paperTitle}
                    {row.topic && <> · {match(row.topic, query)}</>}
                  </small>
                  <b>{match(row.title || t('阅读便笺', 'Reading notes'), query)}</b>
                  <span>{match(row.excerpt, query)}</span>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
          <div className="row desk-note-status">
            <small role="status">
              {offset + 1}–{offset + data.items.length} / {data.count}
            </small>
            <span className="grow" />
            {data.count > data.items.length && (
              <>
                <Btn
                  icon={ChevronLeft}
                  label={t('上一页便笺', 'Previous notes')}
                  disabled={busy || !offset}
                  onClick={() => move(offset - 30)}
                />
                <Btn
                  icon={ChevronRight}
                  label={t('下一页便笺', 'Next notes')}
                  disabled={busy || offset + data.items.length >= data.count}
                  onClick={() => move(offset + 30)}
                />
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
