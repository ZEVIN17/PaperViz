import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Btn, useApp } from './ui'
import { paperMatcher, resultSlice } from './paper-find'
import './paper-find.css'

// Spend at most a short slice between page boundaries. A replacement
// query, close, or changed index invalidates both the work and its result.
function useResults(match, pages) {
  const batch = useMemo(() => match && { match, pages }, [match, pages])
  const [done, setDone] = useState(null)
  useEffect(() => {
    if (!batch) {
      setDone(null)
      return
    }
    let stopped = false
    async function scan() {
      const stream = batch.match(batch.pages)
      let step = stream.next()
      while (!step.done) {
        await scheduler.yield()
        if (stopped) return
        step = stream.next()
      }
      setDone({ batch, results: step.value })
    }
    scan()
    return () => {
      stopped = true
    }
  }, [batch])
  return batch && done?.batch === batch ? done.results : null
}

export function usePaperFind(open, pages) {
  const [value, setValue] = useState('')
  const [target, setTarget] = useState(null)
  const input = useRef(),
    queued = useRef(),
    pending = useRef(),
    locate = useRef()
  function cancelJump() {
    queued.current = null
    pending.current = null
  }
  useLayoutEffect(() => {
    if (!open) {
      cancelJump()
      setTarget(null)
    }
  }, [open])
  const match = useMemo(() => open && paperMatcher(value), [open, value])
  const results = useResults(match, pages)
  const waiting = !!match && !results
  const group = results && results.groups.get(target?.page.num)
  // A preceding batch may arrive while the user is going through results.
  // Keep the same occurrence, even if its ordinal has changed.
  const active = group && group.page === target.page ? target : null
  const index = active ? group.first + active.local : -1
  function change(text) {
    cancelJump()
    setValue(text)
    setTarget(null)
  }
  function choose(item) {
    setTarget(item)
    pending.current = item
  }
  return {
    value,
    change,
    results,
    waiting,
    active,
    index,
    input,
    queued,
    pending,
    choose,
    locate,
    cancelJump,
  }
}

const size = 24
function excerpt({ start, end, page }) {
  const text = page.body
  const before = text
    .slice(Math.max(0, start - 37), start)
    .split('\n')
    .at(-1)
  const after = text.slice(end, end + 65).split('\n')[0]
  return (
    <span>
      {before.length > 36 ? '…' + before.slice(-36) : before}
      <mark>{text.slice(start, end)}</mark>
      {after.length > 64 ? after.slice(0, 64) + '…' : after}
    </span>
  )
}

export function PaperFind({ search, visit, close, progress }) {
  const { t } = useApp()
  const { value, input, index, results } = search
  const total = results?.total || 0
  const [start, setStart] = useState(0)
  const list = useRef()
  const { queued } = search
  const caption = t('全文查找', 'Find in paper')
  // A bounded result list keeps single-letter queries usable on long papers.
  const from = start < total ? start : 0
  const rows = resultSlice(results, from, size)
  useLayoutEffect(() => {
    input.current?.select()
  }, [])
  useLayoutEffect(() => {
    const current = list.current.querySelector('[aria-current]')
    if (current) current.scrollIntoView({ block: 'nearest' })
    else list.current.scrollTop = 0
  }, [search.active, from, value])
  useLayoutEffect(() => {
    if (results && queued.current) {
      const delta = queued.current
      queued.current = null
      step(delta)
    }
  }, [results])
  function step(delta) {
    if (search.waiting) {
      queued.current = delta
      return
    }
    if (!total) return
    const next = index < 0 ? (delta < 0 ? total - 1 : 0) : (index + delta + total) % total
    setStart(Math.floor(next / size) * size)
    visit(resultSlice(results, next, 1)[0])
  }
  return (
    <div className="drawer paper-find" role="search" aria-label={caption}>
      <div className="row find-head">
        <h3>{caption}</h3>
        <span className="grow" />
        <Btn icon={X} label={t('关闭', 'Close')} onClick={close} />
      </div>
      <div className="row find-tools">
        <input
          type="search"
          autoFocus
          ref={input}
          aria-label={caption}
          placeholder={t('查找词句', 'Word or phrase')}
          value={value}
          onChange={(e) => {
            search.change(e.target.value)
            setStart(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (['Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
              e.preventDefault()
              step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1)
            }
          }}
        />
        <Btn
          icon={ChevronUp}
          disabled={!total}
          label={t('上一处', 'Previous match')}
          onClick={() => step(-1)}
        />
        <Btn
          icon={ChevronDown}
          disabled={!total}
          label={t('下一处', 'Next match')}
          onClick={() => step(1)}
        />
      </div>
      <div className="row find-meta" role="status">
        <span>
          {total
            ? index < 0
              ? t(total + ' 处', total === 1 ? '1 match' : total + ' matches')
              : index + 1 + ' / ' + total
            : !value.trim()
              ? t('回车查找下一处', 'Enter for next match')
              : search.waiting
                ? t('正在查找…', 'Searching…')
                : !results
                  ? t('请缩短至 1024 个字符以内', 'Use up to 1,024 characters')
                  : progress
                    ? t('暂未找到', 'No matches yet')
                    : t('未找到匹配的文字', 'No matches')}
        </span>
        {progress && (
          <small>
            {t('已索引 ', 'Indexed ')}
            {progress}
          </small>
        )}
      </div>
      <div className="scroll find-rows" ref={list}>
        {from > 0 && (
          <button className="find-turn" onClick={() => setStart(from - size)}>
            {t('前一组', 'Previous results')}
          </button>
        )}
        {rows.map((item) => (
          <button
            className="result"
            key={item.index}
            aria-current={index === item.index ? 'true' : undefined}
            onClick={() => visit(item)}
          >
            <b>
              {item.page.num}
              {item.page.ocrActive && <small>OCR</small>}
            </b>
            {excerpt(item)}
          </button>
        ))}
        {from + size < total && (
          <button className="find-turn" onClick={() => setStart(from + size)}>
            {t('后一组', 'More results')}
          </button>
        )}
      </div>
    </div>
  )
}
