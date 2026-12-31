import React, { useState, useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { call, Btn, useApp } from './ui'
import { useReading } from './reading-context'
import './compare.css'

// The worker clips excerpts by UTF-16 offset. A boundary can cut through
// an emoji. Drop only an orphaned half, never change the indexed text.
const quote = (r) =>
  (r.left + r.match + r.right).replace(/^…[\uDC00-\uDFFF]/, '…').replace(/[\uD800-\uDBFF]…$/, '…')
const slot = (n) => Number.isSafeInteger(n) && n > 0

// The query lives only in this picker. A result becomes a document
// reference only after the reader selects that particular passage.
export function Compare({ page, value, onChange, onVerified }) {
  const { t, lib } = useApp()
  const { id, pages } = useReading()
  const source = value && pages[page - 1]?.body
  const [query, search] = useState('')
  const [offset, start] = useState(0)
  const [result, set] = useState(null)
  const [checked, check] = useState(null)
  const input = useRef(null)
  const list = useRef(null)
  const q = query.trim()
  useEffect(() => {
    let live = true
    if (value) {
      call('connect.compare', { paper: id, page, compare: value }).then(
        (r) => {
          if (live) check({ value, page, source, lib: lib.papers, ...r })
        },
        () => {
          if (live) check({ value, page, source, lib: lib.papers, ok: false })
        },
      )
      return () => {
        live = false
      }
    }
    if (!q) return
    const timer = setTimeout(async () => {
      try {
        const data = await call('passages', { q, offset })
        if (live) {
          set({
            q,
            lib: lib.papers,
            offset,
            rows: data.slice(0, 40).filter((r) => r.paper !== id && slot(r.page) && quote(r).length <= 512),
            more: data.length > 40,
          })
          if (list.current) list.current.scrollTop = 0
        }
      } catch {
        if (live) set({ q, offset, lib: lib.papers, error: true })
      }
    }, 140)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, page, value, source, q, offset, lib.papers])
  const verify =
    checked?.value === value &&
    checked?.page === page &&
    checked?.source === source &&
    checked?.lib === lib.papers &&
    checked
  useEffect(() => {
    onVerified?.(verify?.ok ? { value, page, lib: lib.papers } : null)
    return () => onVerified?.(null)
  }, [verify, value, page, lib.papers, onVerified])
  const found = result?.q === q && result?.offset === offset && result.lib === lib.papers ? result : null
  function navigate(e) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next =
        e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
      if (next) next.focus()
      else if (e.key === 'ArrowUp') input.current?.focus()
    }
  }
  function clear() {
    onChange(undefined)
    search('')
    set(null)
    check(null)
    start(0)
    requestAnimationFrame(() => input.current?.focus())
  }
  function choose(r) {
    onChange({ paper: r.paper, page: r.page, text: quote(r) })
    search('')
    set(null)
    start(0)
  }
  return (
    <section className="compare-sources" aria-label={t('对照摘录', 'Compare sources')}>
      <small className="compare-policy">
        {t(
          '只发送 A 第 ' + page + ' 页和 B 摘录，不带聊天记录。',
          'Send page ' + page + ' of A and the excerpt from B without chat history.',
        )}
      </small>
      {value ? (
        <div className="compare-preview">
          <div className="grow" role="status">
            {!verify ? (
              t('核对原文…', 'Checking source…')
            ) : !verify.ok ? (
              t('摘录不可用，请移除后重选', 'Passage unavailable. Clear and choose another.')
            ) : (
              <>
                <strong>
                  B · {verify.title} · p. {value.page}
                </strong>
                <div className="compare-quote scroll" tabIndex={0}>
                  {value.text}
                </div>
              </>
            )}
          </div>
          <Btn icon={X} label={t('移除对照摘录', 'Clear comparison')} onClick={clear} />
        </div>
      ) : (
        <>
          <div className="compare-search">
            <Search size={14} />
            <input
              ref={input}
              type="search"
              value={query}
              maxLength={180}
              onChange={(e) => {
                search(e.target.value)
                start(0)
                set(null)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'ArrowDown' && found?.rows?.length) {
                  e.preventDefault()
                  list.current?.querySelector('button')?.focus()
                }
                if (e.key === 'Enter') e.preventDefault()
              }}
              aria-label={t('搜索其他论文原文', 'Search other papers')}
              placeholder={t('B · 在其他论文中找原文', 'B · Find a passage in another paper')}
            />
            {!!offset && (
              <Btn
                icon={ChevronLeft}
                label={t('上一组', 'Previous matches')}
                onClick={() => start(offset - 40)}
              />
            )}
            {found?.more && (
              <Btn
                icon={ChevronRight}
                label={t('下一组', 'More matches')}
                onClick={() => start(offset + 40)}
              />
            )}
          </div>
          {q && (
            <div className="compare-results scroll" ref={list}>
              {!found || !found.rows?.length ? (
                <small role="status">
                  {!found
                    ? t('正在本地检索…', 'Searching locally…')
                    : found.error
                      ? t('检索失败，请重试', 'Search failed. Try again.')
                      : found.more
                        ? t('这组没有其他论文，请翻页', 'No other papers here. Try more matches.')
                        : t('没有匹配的其他论文', 'No matches in other papers')}
                </small>
              ) : (
                found.rows.map((r) => (
                  <button
                    type="button"
                    key={r.paper + '-' + r.page}
                    onKeyDown={navigate}
                    onClick={() => choose(r)}
                  >
                    <strong>
                      {r.title} · p. {r.page}
                    </strong>
                    <span>
                      {r.left}
                      <mark>{r.match}</mark>
                      {r.right}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

// Render historical content even after its source goes away. Never print a
// saved title or excerpt here. Resolve B again on click and never fall back
// to the same page number in the currently open paper.
export function CompareContent({ message }) {
  const { t, toast, open } = useApp()
  const { id, go, pages } = useReading()
  const { page, compare, role } = message
  const content = typeof message.content === 'string' ? message.content : ''
  const navigation = useRef(0)
  useEffect(
    () => () => {
      navigation.current++
    },
    [id, page, compare],
  )
  async function other() {
    const ticket = ++navigation.current
    const missing = () => toast(t('原文已更改或不可用', 'Source changed or unavailable'))
    try {
      const data = await call('connect.compare', { paper: id, page, compare })
      if (ticket !== navigation.current) return
      if (!data.ok) return missing()
      const doc = await call('open', { id: compare.paper })
      if (ticket !== navigation.current) return
      if (!doc || doc.deleted || doc.id !== compare.paper || doc.id === id) return missing()
      await open(doc, { page: compare.page, text: compare.text.replace(/^…|…$/gu, '') })
    } catch {
      if (ticket === navigation.current) missing()
    }
  }
  function cite(value, key) {
    const m = /^\[([AB]) p\.\s*(\d+)\]$/.exec(value)
    if (!m || !slot(+m[2])) return value
    const isA = m[1] === 'A'
    if (
      isA
        ? +m[2] !== page || page > pages.length
        : +m[2] !== compare?.page || !compare?.paper || compare.paper === id
    )
      return value
    return (
      <button
        type="button"
        className="cite compare-link"
        key={key}
        onClick={
          isA
            ? () => {
                navigation.current++
                go(page)
              }
            : other
        }
      >
        {value}
      </button>
    )
  }
  if (role === 'user')
    return (
      <>
        <div className="compare-source-links">
          {slot(page) && cite('[A p. ' + page + ']', 'A')}
          {slot(compare?.page) && cite('[B p. ' + compare.page + ']', 'B')}
        </div>
        <div>{content}</div>
      </>
    )
  return <div>{content.split(/(\[[AB] p\.\s*\d+\])/g).map(cite)}</div>
}
