import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Layers2, Search } from 'lucide-react'
import { Btn, Picker, useApp } from './ui'
import { searchSources } from './vision-index'

// A native popover keeps the paper and preview fixed and returns focus on Esc.
export function VisionIndex({ item, choices, targets, show, names, kind, setKind, page, total }) {
  const { t } = useApp()
  const [open, setOpen] = useState(false)
  const layer = useRef(),
    trigger = useRef(),
    id = useId()
  const position = choices.findIndex((c) => c.key === item?.key)
  const title = item?.label || (item?.id ? t('固定图', 'Pin') : item ? 'p. ' + item.page : t('全部', 'All'))
  const count = position < 0 ? choices.length : position + 1 + ' / ' + choices.length
  function select(source, filter) {
    setKind(filter || 'all')
    layer.current.hidePopover()
    trigger.current.focus({ preventScroll: true })
    show(source)
  }
  return (
    <>
      <Btn
        ref={trigger}
        className="v-index-trigger"
        label={t('展开图表索引', 'Browse sources')}
        icon={Layers2}
        aria-description={title + ' · ' + count}
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
      >
        <span className="v-index-name">{t('图表索引', 'Browse')}</span>
        <b data-page={item?.page}>{title}</b>
        <span className="v-count">{count}</span>
        <ChevronDown size={13} />
      </Btn>
      <section
        ref={layer}
        id={id}
        className="v-index pv-pop scroll"
        popover="auto"
        onBeforeToggle={(e) => {
          if (e.newState === 'open') setOpen(true)
        }}
        onToggle={(e) => {
          if (e.newState === 'open')
            layer.current.querySelector('input[type=search]')?.focus({ preventScroll: true })
          else setOpen(false)
        }}
        role="group"
        aria-label={t('原文线索', 'Source matches')}
      >
        {open && (
          <Browse {...{ item, targets, names, select, total }} initial={kind} page={item?.page || page} />
        )}
      </section>
    </>
  )
}

function Browse({ item, targets, names, initial, select, page, total }) {
  const { t } = useApp()
  const [number, setNumber] = useState(String(page)),
    [query, setQuery] = useState(''),
    [kind, setKind] = useState(initial)
  const list = useRef(),
    search = useRef()
  const keyword = query.toLowerCase().trim()
  const results = searchSources(targets, kind, keyword)
  const valid = /^\d+$/.test(number) && +number >= 1 && +number <= total
  useLayoutEffect(() => {
    const current = list.current.querySelector('[aria-current=true]')
    if (!keyword && current) current.scrollIntoView({ block: 'nearest' })
    else list.current.scrollTop = 0
  }, [kind, keyword])
  function navigate(e) {
    if (
      e.target.matches('select') ||
      e.isComposing ||
      e.nativeEvent.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return
    if (e.key === 'Enter' && e.target === search.current) {
      e.preventDefault()
      if (results.length) select(results[0], kind)
      return
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const rows = list.current.querySelectorAll('button')
    if (!rows.length) return
    const i = Array.prototype.indexOf.call(rows, e.target)
    const to = e.key === 'ArrowUp' ? (i < 0 ? rows.length - 1 : i - 1) : i + 1
    e.preventDefault()
    if (!rows[to]) search.current.focus()
    else rows[to].focus()
  }
  return (
    <>
      <div className="v-find" onKeyDown={navigate}>
        <Picker options={names} value={kind} onChange={setKind} label={t('类别', 'Type')} />
        <label>
          <Search size={15} />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('搜索图表与原文线索', 'Search sources')}
            placeholder={t('输入图号、表号或题注', 'Number or caption')}
          />
        </label>
      </div>
      <div className="scroll v-matches" ref={list} onKeyDown={navigate}>
        {results.length ? (
          results.map((b) => (
            <button
              className="result v-ref"
              key={b.key}
              aria-current={item?.key === b.key || undefined}
              onClick={() => select(b, kind)}
            >
              <b>p. {b.page}</b>
              <span>{b.text.slice(0, 125)}</span>
              {item?.key === b.key && <Check size={16} />}
            </button>
          ))
        ) : (
          <p role="status">
            {t(
              '未找到匹配项。可切换类别或直接预览原页。',
              'No matches. Try another type or preview a page below.',
            )}
          </p>
        )}
      </div>
      <form
        className="v-page"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) select({ page: +number, text: 'p. ' + Number(number) })
        }}
      >
        <span>{t('预览原页', 'Source page')}</span>
        <input
          type="number"
          min={1}
          max={total}
          value={number}
          aria-invalid={!valid}
          aria-label={t('预览页码', 'Preview page')}
          onChange={(e) => setNumber(e.target.value)}
        />
        <span>/ {total}</span>
        <span className="grow" />
        <Btn type="submit" disabled={!valid}>
          {t('预览', 'Preview')}
        </Btn>
      </form>
    </>
  )
}
