import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { OPS } from 'pdfjs-dist'
import { holdPageImages, plateSession } from './page-images'
import {
  Highlighter,
  Quote,
  MessagesSquare,
  Copy,
  LocateFixed,
  Languages,
  X,
  NotebookText,
  Plus,
  Minus,
} from 'lucide-react'
import { Btn, useApp } from './ui'
import { useReading } from './reading-context'
import { pageGeometry, bindParagraphs, textMask } from './page-geometry'
import { typeset, typography, positionedStyle } from './typeset'
import { adjacentPassage } from './translation-session'

const markColor = '#ffcf59'
const percent = (n) => 100 * n + '%'
const rectStyle = (r) => ({
  left: percent(r.x),
  top: percent(r.y),
  width: percent(r.w),
  height: percent(r.h),
})
const overlaps = (a, b) =>
  b.page === a.page &&
  Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) &&
  Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)
function hit(item) {
  const r = item.rects[0]
  if (!r) return { ...item.block, rects: [] }
  return { ...item.block, page: r.page, rects: item.rects, x: r.x, w: r.w }
}
// Restore selectable, transparent hit areas only over ink the original
// page still draws. Placed text uses real DOM glyphs and native selection.
function originalLines(item, measure, width, height) {
  const style = { family: 'Arial, sans-serif' }
  const rows = item.rows.length
    ? item.rows
    : [
        {
          x: item.rects[0].x * width,
          y: item.rects[0].y * height + 10,
          end: (item.rects[0].x + item.rects[0].w) * width,
          size: 10,
        },
      ]
  let used = 0
  return rows.map((row, i) => {
    const normalized = item.runs
      .filter((run) => Math.abs(run.y - row.y) < row.size * 0.4)
      .map((run) => run.key)
      .join('')
    const original = item.block.text
    const first = used
    let count = 0
    if (i === rows.length - 1) used = original.length
    else
      while (count < normalized.length && used < original.length) {
        const char = original[used++]
        if (!/\s/u.test(char)) count += char.normalize('NFKC').length
      }
    const text = original.slice(first, used)
    const scale = (row.end - row.x) / Math.max(1, measure(text, style) * row.size)
    return (
      <span
        key={i}
        className="pv-ghost"
        style={{
          left: row.x,
          top: row.y - row.size * 0.88,
          fontSize: row.size,
          transform: 'scaleX(' + scale + ')',
        }}
      >
        {text}
      </span>
    )
  })
}
const Ink = memo(function Ink({ layout, measure, focusKey, marked, activate, hover, language }) {
  return layout.items.map((item) => {
    const b = item.block,
      key = b.key
    const selected = key === focusKey
    const visible = item.kind === 'placed'
    const color = marked.get(key)
    return (
      <div
        key={key}
        className={'pv-block ' + (selected ? 'picked ' : '') + (visible ? 'translated' : '')}
        data-key={key}
        data-kind={item.kind}
        onMouseEnter={() => hover(hit(item))}
        onMouseLeave={() => hover(null)}
        onClick={(e) => activate(item, e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            activate(item, e.currentTarget)
          }
        }}
      >
        {(visible ? item.fragments : item.rects).map((r, i) => (
          <i
            key={i}
            className="pv-hit"
            style={{
              ...(visible ? { left: r.x, top: r.top, width: r.width, height: r.size } : rectStyle(r)),
              backgroundColor: color,
            }}
          />
        ))}
        {visible
          ? item.fragments.map((f, i) => (
              <span key={i} style={positionedStyle(f, item.style)}>
                {f.text}
              </span>
            ))
          : originalLines(item, measure, layout.width, layout.height)}
        {item.kind === 'note' && (
          <button
            className="pv-note"
            style={{
              left: Math.max(1, item.rects[0].x * layout.width - 12),
              top: item.rects[0].y * layout.height,
            }}
            title={language ? '查看译注' : 'Open translation note'}
            aria-label={(language ? '译注 ' : 'Translation note ') + (item.index + 1)}
          >
            +
          </button>
        )}
      </div>
    )
  })
})
// Text-only OCR and the optional single-passage workflow use a list.
// Neither needs to allocate or expose an untranslated PDF canvas.
function Transcript({
  record,
  blocks,
  values,
  selected,
  high,
  activate,
  language: zh,
  num,
  width,
  height,
  top,
  report,
  presented,
}) {
  // No PDF canvas or font metrics under an opaque transcript. Export and
  // inspection use the same ordering and classification of these notes.
  const ocr = !!record?.ocrActive
  const layout = useMemo(() => {
    if (ocr)
      return typeset(
        { ...record, blocks: blocks || [], translations: values },
        { width: record.width, height: record.height, runs: [] },
      )
    return {
      items: (blocks || []).map((block, index) => ({
        block,
        index,
        value: values[index],
        rects: block.rects || [],
        kind: values[index] ? 'passage' : 'pending',
      })),
      notes: [],
    }
  }, [record, blocks, values, ocr])
  useLayoutEffect(() => {
    presented?.(false)
  }, [presented])
  useEffect(() => {
    report(num, layout)
    return () => report(num, null)
  }, [layout, num, report])
  const list = useRef()
  useLayoutEffect(() => {
    const root = list.current
    const row = root.querySelector('[aria-current="true"]')
    if (!row) return
    const top = row.offsetTop
    const limit = root.clientHeight * 0.6
    if (top < root.scrollTop || top + Math.min(row.offsetHeight, limit) > root.scrollTop + limit)
      root.scrollTop = Math.max(0, top - 16)
  }, [selected])
  return (
    <div className="pv-sheet" data-leaf={num} data-ready={!!record} style={{ width, height, top }}>
      <div className="pv-transcript" style={{ fontSize: Math.max(14, Math.min(26, width / 36)) }}>
        <header>
          <strong>{ocr ? (zh ? '识别页对照' : 'OCR passages') : zh ? '逐段对照' : 'Passages'}</strong>
          <span>
            {ocr && 'OCR · '}p. {num}
          </span>
        </header>
        <small>
          {!ocr
            ? zh
              ? '选择一段翻译或核对。已译段落直接显示译文。'
              : 'Choose a passage to translate or review it.'
            : zh
              ? '按识别顺序排列，已译段显示译文。选择段落核对原文。'
              : 'Translations appear where available. Select a passage to check the recognized text.'}
        </small>
        <div ref={list} className="scroll">
          {layout.items.map((item) => (
            <button
              key={item.block.key}
              className={'pv-note pv-block' + (item.block.key === selected ? ' picked' : '')}
              data-key={item.block.key}
              data-kind={item.kind}
              data-marked={high[item.block.key] ? true : undefined}
              aria-label={
                (ocr ? (zh ? '译注 ' : 'Translation note ') : zh ? '段落 ' : 'Passage ') + (item.index + 1)
              }
              aria-current={item.block.key === selected ? 'true' : undefined}
              aria-describedby={'ocr-' + item.block.key}
              onClick={() => activate(item)}
            >
              <span>{String(item.index + 1).padStart(2, '0')}</span>
              <span id={'ocr-' + item.block.key}>{item.value || item.block.text}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
function usePaint(pdf, num, layout, width, scale) {
  const paper = useRef()
  const [error, fail] = useState()
  const [painted, display] = useState()
  const selection = layout
    ? [...layout.hidden].join(',') +
      '|' +
      [...layout.partial.entries()].map(([k, v]) => k + ':' + [...v].join(',')).join(';')
    : ''
  const target = Math.min(4350, Math.ceil(width * scale))
  const resolution = useRef(0)
  // Keep crisp zoomed pages while mounted. Eviction bounds the GPU budget.
  if (target > resolution.current) resolution.current = target
  const pixels = resolution.current
  const ready = Boolean(layout)
  const plates = useMemo(() => plateSession(), [pdf, num, selection, layout?.geometry])
  useEffect(() => plates.clear, [plates])
  useEffect(() => {
    if (!ready) return
    let alive = true,
      task
    const surface = document.createElement('canvas')
    async function draw(usePlate = layout.requiresPlate) {
      let page = await pdf.getPage(num)
      let temporary
      let complete = false
      try {
        if (!alive) return
        if (usePlate) {
          temporary = plates.take()
          if (!temporary) {
            const [{ plate }, { openPdf }] = await Promise.all([import('./pdf-ink'), import('./Pdf')])
            if (!alive) return
            const data = await plate(pdf, num, layout)
            if (!alive) return
            // PDF.js may transfer the buffer during openPdf.
            temporary = { bytes: data.byteLength, doc: await openPdf(data), uses: 0 }
          }
          if (!alive) return
          page = await temporary.doc.getPage(1)
        }
        if (!alive) return
        const base = page.getViewport({ scale: 1 })
        const effective = Math.min(
          pixels / base.width,
          Math.sqrt(15_000_000 / (base.width * base.height)),
          5600 / base.height,
        )
        const viewport = page.getViewport({ scale: effective })
        surface.width = Math.ceil(viewport.width)
        surface.height = Math.ceil(viewport.height)
        const mask =
          !temporary && layout.hidden.size
            ? textMask(layout.geometry.runs, layout.hidden, OPS.showText)
            : null
        task = page.render({
          viewport,
          canvas: surface,
          operationsFilter: mask?.filter,
        })
        await task.promise
        if (!alive) return
        // Only publish a verified canvas. An unfamiliar display list uses
        // the independent vector rewrite shared with export, off screen.
        if (mask && !mask.complete()) return draw(true)
        const old = paper.current.firstChild
        paper.current.replaceChildren(surface)
        if (old) old.width = old.height = 0
        display(selection)
        fail(null)
        complete = true
      } finally {
        if (temporary) await plates.release(temporary, complete && alive, page)
      }
    }
    draw().catch((e) => {
      if (alive) fail(e.message)
    })
    return () => {
      alive = false
      task?.cancel()
      if (!surface.parentElement) surface.width = surface.height = 0
    }
  }, [pdf, num, ready, pixels, selection, plates])
  useEffect(() => {
    const node = paper.current
    return () => {
      const surface = node?.firstChild
      if (surface) surface.width = surface.height = 0
    }
  }, [])
  return { paper, error, ready: ready && selection === painted }
}
function Sheet({
  pdf,
  num,
  record,
  blocks,
  width,
  height,
  top,
  measure,
  marks,
  selected,
  high,
  activate,
  hover,
  report,
  values,
  language,
  presented,
}) {
  const [loaded, load] = useState()
  const [error, fail] = useState()
  useEffect(() => {
    if (!record) return
    let alive = true,
      release
    pdf
      .getPage(num)
      .then((page) => {
        if (!alive) return
        release = holdPageImages(pdf, page)
        return pageGeometry(page, OPS)
      })
      .then(
        (geometry) => {
          if (alive) load(geometry)
        },
        (e) => {
          if (alive) fail(e.message)
        },
      )
    return () => {
      alive = false
      release?.()
    }
  }, [pdf, num, record])
  const page = useMemo(() => (record && blocks ? { ...record, blocks } : null), [record, blocks])
  const bound = useMemo(() => (loaded && page ? bindParagraphs(page, loaded) : null), [loaded, page])
  const projected = useMemo(
    () => (bound ? typeset({ ...page, translations: values }, loaded, measure, bound) : null),
    [bound, page, loaded, values, measure],
  )
  const [unsafe, retain] = useState(false)
  const layout = useMemo(() => {
    if (!projected || !unsafe) return projected
    const items = projected.items.map((row) => (row.kind === 'placed' ? { ...row, kind: 'note' } : row))
    return {
      ...projected,
      items,
      notes: items.filter((row) => row.kind === 'note'),
      hidden: new Set(),
      partial: new Map(),
      requiresPlate: false,
    }
  }, [projected, unsafe])
  const { paper, error: drawError, ready } = usePaint(pdf, num, layout, width, window.devicePixelRatio || 1)
  useLayoutEffect(() => {
    if (ready || error || drawError) presented?.(false)
  }, [ready, error, drawError, presented])
  useEffect(() => {
    // An unsafe copy of a shared table operator must never blank a page.
    if (drawError && layout?.hidden.size) retain(true)
  }, [drawError, layout])
  const marked = useMemo(() => {
    const colors = new Map()
    if (layout)
      for (const item of layout.items) {
        if (high[item.block.key]) colors.set(item.block.key, markColor)
        const mark = marks.find(
          (m) =>
            (!m.translationKey || !m.source || m.source === item.block.text) &&
            m.rects?.some((r) => item.rects.some((other) => overlaps(other, r))),
        )
        if (mark) colors.set(item.block.key, mark.color)
      }
    return colors
  }, [marks, layout, high])
  useEffect(() => {
    if (!layout) return
    report(num, layout)
    return () => report(num, null)
  }, [layout, num, report])
  return (
    <div className="pv-sheet" data-leaf={num} data-ready={ready} style={{ width, height, top }}>
      <div className="pv-canvas" ref={paper} />
      {error || drawError ? (
        <p className="warn">{error || drawError}</p>
      ) : !ready ? (
        <div className="pv-skeleton">p. {num}</div>
      ) : null}
      {ready && layout && (
        <div
          className="pv-ink"
          style={{
            width: layout.width,
            height: layout.height,
            transform: 'scale(' + width / layout.width + ')',
          }}
        >
          <Ink
            layout={layout}
            measure={measure}
            focusKey={selected}
            marked={marked}
            activate={activate}
            hover={hover}
            language={language}
          />
        </div>
      )}
    </div>
  )
}
const same = (a, b) => a === b || (a?.length === b?.length && a.every((x, i) => x === b[i]))
const Leaf = memo(
  (props) => (props.passages || props.record?.ocrActive ? <Transcript {...props} /> : <Sheet {...props} />),
  (a, b) => Object.keys(a).every((k) => (k === 'values' ? same(a[k], b[k]) : a[k] === b[k])),
)
function offsets(pages, width) {
  let y = 18
  return pages.map((pg, i) => {
    const source = pg || pages[0] || { width: 612, height: 792 }
    const height = (width * source.height) / source.width
    const row = { top: y, height, num: i + 1 }
    y += height + 18
    return row
  })
}
function locate(rows, scrollTop) {
  const y = scrollTop + 18
  let l = 0,
    r = rows.length - 1
  while (l < r) {
    const mid = (l + r + 1) >> 1
    if (rows[mid].top > y) r = mid - 1
    else l = mid
  }
  const row = rows[l]
  return { page: l + 1, offset: row ? Math.max(0, (y - row.top) / row.height) : 0 }
}
export function Folio({
  passages,
  presented,
  memory,
  indexed,
  values,
  tr,
  high,
  mark,
  selected,
  select,
  linked,
  busy,
  run,
  reveal,
  issue,
}) {
  const { pdf, pages, viewport, position, zoom, go, marks, setHover, sendTo, focus } = useReading()
  const { t, toast } = useApp()
  const [scale, resize] = useState(memory.current.scale)
  memory.current.scale = scale
  const [center, move] = useState((!linked && memory.current.position?.page) || position.current.page || 1)
  const [excerpt, pick] = useState('')
  const [notes, update] = useState(0)
  const root = useRef()
  const expected = useRef()
  const leftTarget = useRef()
  const pos = useRef((!linked && memory.current.position) || { ...position.current })
  useLayoutEffect(
    () => () => {
      memory.current.position = { ...pos.current }
    },
    [],
  )
  // The provisional 260px width used to commit a miniature page before
  // ResizeObserver ran. Measure exactly this pane, including its gutter,
  // before the first paint and on changes. No per-scroll layout reads.
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const node = root.current
    const measure = () => {
      const value = node.clientWidth
      if (value) setWidth(value)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const sourceWidth = viewport.current?.clientWidth || 0
  const balanced =
    linked && sourceWidth > 0 && Math.abs(sourceWidth - width) < Math.min(sourceWidth, width) * 0.15
  const fit = Math.max(
    250,
    Math.round(Math.min(930, Math.max(260, (balanced ? sourceWidth : width) - 44)) * zoom * scale),
  )
  const rows = useMemo(() => offsets(pages, fit), [pages, fit])
  const measure = useMemo(typography, [])
  const sheets = useRef(new Map())
  const live = useRef()
  live.current = { go, center, selected, linked }
  const report = useMemo(
    () => (n, layout) => {
      if (layout) sheets.current.set(n, layout)
      else sheets.current.delete(n)
      if (n === live.current.center) update(layout?.notes.length || 0)
    },
    [],
  )
  const jump = useMemo(
    () => (location) => {
      const n = location.page,
        r = rows[n - 1],
        node = root.current
      if (!r || !node) return
      node.scrollTop = r.top + r.height * location.offset - 18
      expected.current = node.scrollTop
      pos.current = { ...location }
      move(n)
    },
    [rows],
  )
  const activate = useMemo(
    () => (item, el) => {
      const b = hit(item)
      const sel = getSelection()
      const text =
        el && sel && !sel.isCollapsed && el.contains(sel.anchorNode) && el.contains(sel.focusNode)
          ? sel.toString().trim()
          : ''
      pick(
        text
          ? { text, key: b.key, source: b.text, version: b.ocrVersion, translated: item.kind === 'placed' }
          : '',
      )
      select(b.key)
      setHover(b)
      if (live.current.linked) {
        const left = viewport.current
        if (left && left.clientWidth) {
          const slot = left.querySelector('[data-page="' + b.page + '"]')
          const size = slot?.getBoundingClientRect(),
            view = left.getBoundingClientRect()
          const top = size && size.top + b.y * size.height
          if (!slot || top < view.top || top > view.bottom - 16)
            live.current.go(b.page, Math.max(0, b.y - 0.09), false)
        }
      }
    },
    [select, setHover, viewport],
  )
  useLayoutEffect(() => {
    if (width) jump(linked ? position.current : pos.current)
  }, [jump, linked, width])
  useEffect(() => {
    if (!linked) return
    const left = viewport.current
    if (!left) return
    // Compute from the physical slot, not the reader's next-page hint.
    // This avoids a jump in the last 100px of each page.
    function sync() {
      if (!left.clientWidth || Math.abs(left.scrollTop - leftTarget.current) < 0.75) return
      leftTarget.current = undefined
      const slots = Array.from(left.querySelectorAll('.slot .page'))
      const current = slots.findLast((a) => a.parentNode.offsetTop <= left.scrollTop + 19)
      if (
        current?.offsetHeight &&
        current.parentNode.offsetTop + current.offsetHeight + 36 > left.scrollTop
      ) {
        jump({
          page: +current.dataset.page,
          offset: Math.max(0, (left.scrollTop + 18 - current.parentNode.offsetTop) / current.offsetHeight),
        })
      } else jump(position.current)
    }
    left.addEventListener('scroll', sync, { passive: true })
    return () => left.removeEventListener('scroll', sync)
  }, [viewport, jump, linked])
  useEffect(() => {
    if (
      selected &&
      focus?.target === 'translate' &&
      focus?.request &&
      selected.startsWith(focus.page === undefined ? '#' : selected.split('-')[0] + '-' + focus.page + '-')
    ) {
      const b = indexed.get(focus.page)?.find((x) => x.key === selected)
      if (b && focus.text && b.text.includes(focus.text.slice(0, 20)))
        jump({ page: b.page, offset: Math.max(0, b.y - 0.09) })
    }
  }, [focus?.request, selected])
  useLayoutEffect(() => {
    if (reveal?.key && reveal.key === selected && memory.current.revealed !== reveal) {
      memory.current.revealed = reveal
      pick('')
      jump(reveal)
      root.current?.focus({ preventScroll: true })
    }
  }, [reveal])
  useEffect(() => {
    update(sheets.current.get(center)?.notes.length || 0)
  }, [center])
  function scroll(e) {
    const node = e.currentTarget
    if (Math.abs(node.scrollTop - expected.current) < 0.75) {
      expected.current = undefined
      return
    }
    expected.current = undefined
    const at = locate(rows, node.scrollTop)
    pos.current = at
    if (center !== at.page) move(at.page)
    if (linked && viewport.current?.clientWidth) {
      go(at.page, at.offset, false)
      leftTarget.current = viewport.current.scrollTop
    }
  }
  const block = indexed.get(Number(selected?.split('-')[1]))?.find((b) => b.key === selected)
  const bound = block && sheets.current.get(block.page)?.items.find((it) => it.block.key === block.key)
  const source = bound && bound.block === block ? hit(bound) : block
  const value = block && tr(block)
  const selectedText =
    excerpt &&
    excerpt.key === block?.key &&
    excerpt.source === block?.text &&
    excerpt.version === block?.ocrVersion &&
    excerpt.text
  const text = selectedText || value || block?.text
  const translated = selectedText ? excerpt.translated : value && text !== block?.text
  const pageLabel = block?.ocrActive
    ? translated
      ? t('识别页译文', 'OCR translation')
      : t('识别文字', 'OCR text')
    : translated
      ? t('译文', 'Translation')
      : ''
  const quote = source && {
    ...source,
    text,
    source: !translated && selectedText ? selectedText : source.text,
    pageLabel,
  }
  const first = Math.max(0, center - 2)
  const close = () => {
    select(null)
    pick('')
    setHover(null)
    root.current?.focus({ preventScroll: true })
  }
  const zh = t(true, false)
  return (
    <div
      className="pv-spread"
      inert={!!presented}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && block) {
          close()
          e.stopPropagation()
        }
      }}
    >
      <div
        ref={root}
        tabIndex={0}
        className="parallel pv-folio scroll"
        role="region"
        aria-label={t('译文', 'Translation')}
        aria-keyshortcuts="ArrowLeft ArrowRight Escape"
        onScroll={scroll}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
          if (e.key === '+' || e.key === '-') {
            e.preventDefault()
            resize((z) => Math.max(0.65, Math.min(2.5, z + (e.key === '+' ? 0.15 : -0.15))))
          }
          if (e.key === '0') resize(1)
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            if (e.shiftKey || e.target !== e.currentTarget) return
            e.preventDefault()
            const next = adjacentPassage(
              indexed,
              pages,
              center,
              block,
              e.key === 'ArrowRight' ? 1 : -1,
              pos.current.offset,
            )
            if (!next) return
            const item = sheets.current.get(next.page)?.items.find((it) => it.block.key === next.key)
            const offset = Math.max(0, (next.y || 0) - 0.11)
            pick('')
            select(next.key)
            setHover(item ? hit(item) : next)
            if (linked) go(next.page, offset, false)
            jump({ page: next.page, offset })
          }
        }}
      >
        <div
          className="pv-sheets"
          style={{ width: fit, height: (rows.at(-1)?.top || 0) + (rows.at(-1)?.height || 0) + 64 }}
        >
          {rows.slice(first, center + 2).map(({ top, height, num }) => {
            const blocks = indexed.get(num)
            return (
              <Leaf
                key={num}
                passages={passages}
                num={num}
                pdf={pdf}
                record={pages[num - 1]}
                blocks={blocks}
                values={values.get(num) || []}
                width={fit}
                height={height}
                top={top}
                selected={selected}
                marks={marks}
                high={high}
                activate={activate}
                report={report}
                presented={num === center ? presented : undefined}
                hover={setHover}
                measure={measure}
                language={zh}
              />
            )
          })}
        </div>
      </div>
      {!block && (
        <div className="pv-zoom">
          {notes > 0 && (
            <Btn
              icon={NotebookText}
              onClick={() => {
                const first = sheets.current.get(center)?.notes[0]
                if (first) activate(first)
              }}
            >
              {t('译注', 'Notes')} {notes}
            </Btn>
          )}
          <Btn
            label={t('缩小译页', 'Zoom translation out')}
            icon={Minus}
            disabled={scale <= 0.65}
            onClick={() => resize(Math.max(0.65, scale - 0.15))}
          />
          <Btn label={t('重置译页缩放', 'Reset translation zoom')} onClick={() => resize(1)}>
            {Math.round(zoom * scale * 100)}%
          </Btn>
          <Btn
            label={t('放大译页', 'Zoom translation in')}
            icon={Plus}
            disabled={scale >= 2.5}
            onClick={() => resize(Math.min(2.5, scale + 0.15))}
          />
        </div>
      )}
      {block && (
        <div className="pv-inspector" role="region" aria-label={t('段落对照', 'Passage details')}>
          <div className="pv-actions">
            <Btn
              icon={LocateFixed}
              label={
                source.ocrActive ? t('定位原页', 'Locate source page') : t('定位原段', 'Locate source')
              }
              onClick={() => {
                go(source.page, Math.max(0, source.y - 0.09), false)
                setHover(source)
              }}
            >
              p. {source.page}
            </Btn>
            <span className="grow" />
            {run && (!value || issue) && (
              <Btn
                disabled={busy}
                icon={Languages}
                className="primary"
                onClick={() => run([block], !!issue)}
              >
                {issue ? t('重试本段', 'Retry') : t('翻译本段', 'Translate paragraph')}
              </Btn>
            )}
            {value && (
              <Btn
                icon={Highlighter}
                label={t('标注译段', 'Mark translation')}
                active={!!high[block.key]}
                disabled={busy}
                onClick={() => mark(source)}
              />
            )}
            <Btn
              icon={Quote}
              label={t('引用译文', 'Quote translation')}
              onClick={() => sendTo('note', quote)}
            />
            <Btn
              icon={MessagesSquare}
              label={t('就此提问', 'Ask about this passage')}
              onClick={() =>
                sendTo('chat', {
                  ...quote,
                  text:
                    '[p. ' +
                    quote.page +
                    '] ' +
                    quote.source +
                    (translated
                      ? '\n' + t('译文选段（需核对）', 'Translated excerpt (verify)') + ' · ' + quote.text
                      : ''),
                })
              }
            />
            <Btn
              icon={Copy}
              label={t('复制所选文字', 'Copy selection')}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text)
                  toast(t('已复制', 'Copied'))
                } catch (e) {
                  toast(e.message)
                }
              }}
            />
            <Btn icon={X} label={t('收起段落', 'Close passage')} onClick={close} />
          </div>
          <div className="scroll pv-pair" aria-live="polite" aria-atomic="true">
            {issue && (
              <small role="status">
                {issue +
                  ' · ' +
                  (value
                    ? t('已保留上一次的译文', 'Previous translation kept')
                    : t('未采用本次译文', 'Translation withheld'))}
              </small>
            )}
            {block.ocrActive ? (
              <small>
                {t(
                  '识别文字仅能定位到页，请对照原图。',
                  'OCR has page-level locations only. Check the scan.',
                )}
              </small>
            ) : (
              bound?.kind === 'note' && (
                <small>
                  {t(
                    '此处保留原字形，译文见下方译注。',
                    'Original glyphs retained. Translation note below.',
                  )}
                </small>
              )
            )}
            <div className="source">{block.text}</div>
            {value && <div className="translated">{value}</div>}
          </div>
        </div>
      )}
    </div>
  )
}
