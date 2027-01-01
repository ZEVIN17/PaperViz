import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
} from 'react'
import {
  ArrowLeft,
  MoreHorizontal,
  ChevronDown,
  Check,
  ChevronRight,
  Languages,
  NotebookPen,
  MessagesSquare,
  ScanSearch,
  Maximize2,
  Minimize2,
  Scan,
  BookOpen,
  BookOpenText,
  Search,
  X,
  Plus,
  Minus,
  Highlighter,
  Underline,
  Eraser,
  Copy,
  Quote,
  Undo2,
  Share2,
  MoveHorizontal,
  ScanText,
  SquareDashedMousePointer,
  PanelLeft,
  Pin,
  Fullscreen,
  TextSearch,
  Square,
} from 'lucide-react'
import { Btn, call, useApp, useSize, uid } from './ui'
import { indexPages } from './indexer'
import { continueTranslationIndex, observeTranslationIndex } from './translation-jobs'
import { readDocument, readerView, cachedPages } from './read-document'
import { pageWindow, lookAhead, extendWindow } from './page-window'
import { quoteLines } from './source-lines'
import { Page, openPdf, extract, renderImage, readSelection, readingGeometry } from './Pdf'
import { OcrReview, usePageRecognition } from './OcrReview'
import { PaperFind, usePaperFind } from './PaperFind'
import { PageNavigation } from './PageNavigation'
import { ReadingMenu } from './ReadingMenu'
import { Notes } from './writing'
import { Chat } from './Chat'
import { EntryGate } from './EntryGate'
import { Translation, Vision } from './panels'
const modKey = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'
import { Reading } from './reading-context'
import './reader-stage.css'
export default function Reader({ paper, reveal }) {
  const { t, lang, home, labels, tools, toast, locate, pref, config } = useApp(),
    id = paper.id,
    m = paper.metadata
  const [initial] = useState(() => readerView(m, paper.jump))
  const [heading, setHeading] = useState(paper)
  const [pdf, F] = useState(),
    [error, Err] = useState(''),
    [pages, G] = useState([]),
    [records, R] = useState({}),
    [marks, H] = useState([]),
    [page, P] = useState(initial.page),
    [panel, V] = useState(initial.panel),
    [full, U] = useState(false),
    [zoom, Z] = useState(initial.zoom),
    [split, W] = useState(initial.split),
    [box, B] = useState(false),
    [selection, S] = useState(),
    [focus, K] = useState(() => paper.jump?.notebook
      ? { target: 'note', request: uid(), notebook: paper.jump.notebook }
      : undefined),
    [drawer, D] = useState(''),
    [toc, O] = useState([]),
    [undo, A] = useState([]),
    [busy, Y] = useState(false),
    [paused, J] = useState(false),
    [rev, T] = useState(0),
    [hover, M] = useState(),
    [temp, Xx] = useState(null),
    [history, I] = useState(initial.history),
    [pass, Password] = useState(''),
    [retry, Retry] = useState(0)
  const viewport = useRef(),
    container = useRef(),
    [viewWidth, viewHeight] = useSize(viewport, true),
    workspace = useSize(container) || window.innerWidth,
    loading = useRef(),
    current = useRef({ page, offset: initial.offset }),
    stopped = useRef(false),
    data = useRef({}),
    jump = useRef(),
    hasLoaded = useRef(false),
    posTimer = useRef(),
    positioned = useRef(null),
    pan = useRef(0),
    lastMotion = useRef(0),
    narrow = workspace < 875
  const find = usePaperFind(drawer === 'search', pages)
  const patch = (metadata) => call('patch', { id, patch: { metadata } })
  function save(kind, v, k = 'all') {
    return call('save', { paper: id, kind, id: k, value: v }).catch((e) => {
      toast(e)
      throw e
    })
  }
  function visibleFraction() {
    const { page: n, offset, fraction } = current.current
    const view = viewport.current,
      slot = view?.querySelector('.page[data-page="' + n + '"]')
    return slot?.offsetHeight && view?.clientHeight
      ? Math.min(1, offset + view.clientHeight / slot.offsetHeight)
      : fraction || offset
  }
  // The final passive save runs after React has removed the viewport.
  // A jump made during a pane resize may still hold the old page height.
  // Sample the settled geometry before removal, without another disk write.
  useLayoutEffect(() => () => {
    if (hasLoaded.current) current.current.fraction = visibleFraction()
  }, [])
  function persist() {
    if (!hasLoaded.current) return
    const { page: n, offset } = current.current
    const pg = data.current.pages?.[n - 1],
      line = pg?.blocks.find((b) => b.bottom >= offset && b.text.length > 20)
    const amount = visibleFraction()
    current.current.fraction = amount
    const i = line ? pg.body.indexOf(line.text) : -1
    patch({
      ...current.current,
      progress: Math.min(1, (n - 1 + amount) / loading.current.numPages),
      ...(line
        ? {
            anchor: {
              page: n,
              text: line.text.slice(0, 190),
              before: pg.body.slice(Math.max(0, i - 55), i),
              after: pg.body.slice(i + line.text.length, i + line.text.length + 55),
            },
          }
        : {}),
    })
  }
  useEffect(() => {
    let alive = true,
      doc
    const run = async () => {
      const ready = await readDocument(paper, pass, call, openPdf, () => alive)
      if (!ready) return
      doc = ready.doc
      const { records: r, pages: cached } = ready
      if (!alive) {
        doc.loadingTask.destroy()
        return
      }
      loading.current = doc
      data.current = r
      R(r)
      // Older releases could save a layout placeholder as OCR geometry.
      // Retain the record and its text while suppressing the false overlay.
      H((r.marks?.[0]?.items || []).map((m) =>
        m.ocrActive && m.translationKey ? { ...m, rects: [] } : m,
      ))
      F(doc)
      const view = readerView(m, paper.jump, doc.numPages)
      if (view.unavailable) {
        jump.current = true
        current.current = { page: view.page, offset: view.offset }
        P(view.page)
        toast(t('原位置超出文档范围，已打开第', 'Original location unavailable. Opened p. ') +
          view.page + t(' 页', ''))
      }
      if (view.history.length !== initial.history.length) I(view.history)
      const a = cachedPages(doc.numPages, cached)
      data.current.pages = a
      G(a.slice())
      let tasks = []
      const info = (await doc.getMetadata().catch(() => null))?.info
      if (!m.manual && info?.Title?.trim()) {
        await call('patch', {
          id,
          automatic: true,
          patch: { title: info.Title, author: info.Author || paper.author },
        })
        if (alive) setHeading({ ...paper, title: info.Title.trim(), author: info.Author || paper.author })
      }
      const outline = await doc.getOutline().catch(() => null)
      async function walk(nodes) {
        for (let item of nodes || []) {
          try {
            let dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
            if (dest?.length)
              tasks.push({
                title: item.title,
                num: typeof dest[0] === 'number' ? dest[0] + 1 : 1 + (await doc.getPageIndex(dest[0])),
              })
          } catch {}
          await walk(item.items)
        }
      }
      await walk(outline)
      if (alive) O(tasks)
      const failures = await indexPages({
        id,
        doc,
        cache: a,
        alive: () => alive,
        paused: () => stopped.current,
        progress: G,
        error: (num, e) => toast(t('索引失败', 'Index failed') + ' · p. ' + num + ' ' + e.message),
      })
      if (alive) {
        G(a.slice())
        J(stopped.current || failures.length > 0)
        persist()
      }
    }
    run().catch((e) => {
      if (alive) Err(e.message)
    })
    return () => {
      alive = false
      clearTimeout(posTimer.current)
      posTimer.current = null
      persist()
      if (doc && !continueTranslationIndex(id, doc, indexPages)) doc.loadingTask.destroy()
    }
  }, [retry])
  useLayoutEffect(() => observeTranslationIndex(id, pages, paused, current), [id, pages, paused])
  useEffect(() => {
    if (pdf) patch({ zoom, split, panel, history })
  }, [pdf, zoom, split, panel, history])
  // Before the first ResizeObserver delivery, a wide unsplit reader already
  // fits the maximum page even after reserving the normal 84 px for controls.
  // Start only the destination sheet. Never publish or position by this estimate.
  const openingWide = !!reveal && !viewWidth && !panel && workspace - 84 - 44 >= 930
  const available = openingWide ? workspace - 84 : viewWidth
  const w = Math.max(250, Math.round(Math.min(930, available - 44) * zoom))
  // A jump can outrun text extraction. Ask only the mounted pages for
  // geometry so an unindexed landscape page never covers the next sheet.
  const [known, setKnown] = useState(() => new Map())
  const measured = React.useCallback((num, width, height) => {
    if (data.current.pages?.[num - 1]) return
    setKnown((old) => {
      const prior = old.get(num)
      if (prior?.width === width && prior?.height === height) return old
      return new Map(old).set(num, { width, height })
    })
  }, [])
  const offsets = useMemo(() => {
    let y = 18
    return pages.map((a, i) => {
      const size = a || known.get(i + 1) || pages[0] || known.get(1)
      const h = w * (size?.width && size.height ? size.height / size.width : 792 / 612)
      let out = { top: y, h }
      y += h + 18
      return out
    })
  }, [pages, w, known])
  const [ahead, anticipate] = useState(0)
  const motion = useRef({ top: 0, ahead: 0 })
  const span = openingWide && offsets.length
    ? [page - 1, page]
    : pageWindow(offsets, page, viewHeight, history.at(-1)?.page)
  const [start, end] = ahead
    ? extendWindow(span, ahead, pages, offsets, w, window.devicePixelRatio)
    : span
  const navigate = useRef()
  navigate.current = go
  function position(top) {
    const el = viewport.current
    el.scrollTop = Math.max(0, top)
    // At the end of a paper or on short landscape sheets, an explicit
    // destination can be visible well below the normal scroll probe.
    positioned.current = el.scrollTop
  }
  // Opening or closing a side panel changes the viewport before the page
  // resizes. Ignore the transient browser clamp, then restore the same edge
  // or intermediate pan. A later horizontal gesture always replaces it.
  function rememberPan(el) {
    if (w > viewWidth && Math.abs(el.clientWidth - viewWidth) < 1)
      pan.current = Math.max(0, Math.min(1, el.scrollLeft / (w - viewWidth)))
  }
  useLayoutEffect(() => {
    if (w <= viewWidth) pan.current = 0
    else if (viewWidth && viewport.current && pan.current)
      viewport.current.scrollLeft = pan.current * (w - viewWidth)
  }, [w, viewWidth])
  function startNavigation(remember) {
    find.cancelJump()
    // A later navigation always wins, even if the first link is still
    // waiting on text extraction and the reader returns to the same page.
    jump.current = true
    if (remember) {
      const from = { ...current.current }
      I((h) => [...h.slice(-39), from])
    }
    M(null)
  }
  function visit(item) {
    // Save the point where reading stopped once per query, not once per hit.
    const num = item.page.num
    startNavigation(!find.active)
    find.choose(item)
    S(null)
    current.current = { page: num, offset: 0 }
    P(num)
    position(offsets[num - 1].top - 18)
  }
  find.locate.current = (item, range) => {
    if (find.pending.current !== item || current.current.page !== item.page.num) return
    find.pending.current = null
    const view = viewport.current
    const rect = range?.getClientRects()[0]
    if (rect?.height && rect.width) {
      const area = view.getBoundingClientRect()
      const p = offsets[item.page.num - 1]
      const y = view.scrollTop + rect.top - area.top - view.clientHeight * 0.31
      current.current.offset = Math.max(0, Math.min(1, (y + 18 - p.top) / p.h))
      position(p.top + p.h * current.current.offset - 18)
      if (rect.left < area.left || rect.right > area.right)
        view.scrollLeft += rect.left - area.left - view.clientWidth * 0.18
      rememberPan(view)
    } else toast(t('已定位至原页，无法确认词句位置', 'Page located. Exact position unavailable.'))
    persist()
  }
  function go(n, y = 0, remember = true, text = '', block = -1, number = false) {
    const num = Math.max(1, Math.min(+n || 1, pages.length)),
      p = offsets[num - 1]
    if (!p) return
    startNavigation(remember)
    if (text) {
      let matches = pages[num - 1]?.blocks?.filter((b) =>
        b.text.toLowerCase().includes(text.slice(0, 65).toLowerCase()),
      )
      const exact = pages[num - 1]?.blocks?.[block]
      if (exact && matches?.includes(exact)) matches = [exact]
      if (pages[num - 1]?.ocrActive) {
        M(null)
        toast(t('已定位至识别文字所在页，暂无段落坐标', 'OCR source page located. Passage position unavailable.'))
      } else if (matches?.length === 1) {
        y = Math.max(0, matches[0].y - (number ? 0.24 : 0.09))
        const target = { ...matches[0], page: num, ...(number && { value: text, numeric: true, siblings: pages[num - 1].blocks }) }
        M(target)
        let refined
        if (!number && block >= 0 && matches[0]===exact) {
          readingGeometry(pdf,num).then(lines=>{
            const rects=quoteLines(num,exact,text,lines)
            if(!rects.length)return
            refined={...target,rects}
            M(active=>active===target?refined:active)
          }).catch(()=>{})
        }
        setTimeout(() => M((active) => active === target || active === refined ? null : active), number ? 3200 : 2000)
      } else toast(t('已定位至原页', 'Located source page'))
    }
    current.current = { page: num, offset: y }
    P(num)
    if (remember) {
      U(false)
      if (narrow) V('')
    }
    position(p.top + y * p.h - 18)
    D('')
    S(null)
    if (remember) persist()
  }
  useLayoutEffect(() => {
    const r = current.current,
      p = offsets[r.page - 1]
    if (!p || !viewWidth) return
    position(p.top + p.h * r.offset - 18)
    if (!hasLoaded.current) {
      hasLoaded.current = true
      persist()
    }
  }, [offsets, viewWidth, full])
  useEffect(() => {
    if (paper.jump?.text && pages[paper.jump.page - 1] && !jump.current) {
      jump.current = true
      go(paper.jump.page, 0, false, paper.jump.text, paper.jump.block)
    }
  }, [pages])
  useLayoutEffect(() => {
    locate.current = ({ page, text, block, notebook, requireOwner }) => {
      if (requireOwner && requireOwner !== id) return false
      // A protocol link back to this paper is an in-place navigation.
      // Replacing the reader would stop its active streams and translations.
      if (requireOwner && !notebook) {
        if (!offsets.length || !viewport.current) return false
        if (!Number.isSafeInteger(page) || !offsets[page - 1]) {
          toast(t('链接中的页码不在本文范围内', 'Page outside this paper'))
          return true
        }
      }
      if (notebook) {
        U(false)
        D('')
        sendTo('note', { notebook })
      } else go(page, 0, true, text, block)
      return true
    }
    return () => {
      locate.current = null
    }
  })
  function scroll() {
    const el = viewport.current
    if (!el.clientWidth || !offsets.length) return
    rememberPan(el)
    if (positioned.current === el.scrollTop) return
    jump.current = true
    positioned.current = null
    find.cancelJump()
    const y = el.scrollTop + 18,
      probe = y + Math.min(100, el.clientHeight * 0.15)
    // Scroll events greatly outnumber page changes. Keep the current slot
    // without reentering React or the binary search on each small movement.
    let lo = current.current.page - 1
    if (!offsets[lo] || probe < offsets[lo].top || offsets[lo + 1]?.top <= probe) {
      lo = 0
      let hi = offsets.length - 1
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (offsets[mid].top <= probe) lo = mid
        else hi = mid - 1
      }
    }
    const offset = Math.max(0, (y - offsets[lo].top) / offsets[lo].h)
    if (current.current.page !== lo + 1) {
      current.current = { page: lo + 1, offset }
      P(lo + 1)
    } else current.current.offset = offset
    if (selection) S(null)
    // One timer for a gesture, rather than cancelling 120 timers per second.
    const now = performance.now()
    const next = lookAhead(el.scrollTop - motion.current.top, now - lastMotion.current)
    if (motion.current.ahead !== next) {
      motion.current.ahead = next
      anticipate(next)
    }
    motion.current.top = el.scrollTop
    lastMotion.current = now
    if (!posTimer.current)
      posTimer.current = setTimeout(function settle() {
        const wait = 130 - (performance.now() - lastMotion.current)
        if (wait > 0) posTimer.current = setTimeout(settle, wait)
        else {
          posTimer.current = null
          if (motion.current.ahead) {
            motion.current.ahead = 0
            anticipate(0)
          }
          persist()
        }
      }, 130)
  }
  function toggle(k) {
    U(false)
    V((v) => (v === k ? '' : k))
    S(null)
    D('')
  }
  function change(marksNew) {
    A((a) => [...a.slice(-50), marks])
    H(marksNew)
    save('marks', { items: marksNew })
    S(null)
    getSelection().removeAllRanges()
  }
  function undoMark() {
    if (undo.length) {
      let next = undo.at(-1)
      A(undo.slice(0, -1))
      H(next)
      save('marks', { items: next })
    }
  }
  const zoomBy = (d) => Z((z) => Math.max(0.45, Math.min(3, +(z + d).toFixed(2))))
  function prev() {
    let r = history.at(-1)
    if (r) {
      I(history.slice(0, -1))
      go(r.page, r.offset, false)
    }
  }
  useEffect(() => {
    function key(e) {
      if (
        document.querySelector('dialog[open],.pv-pop:popover-open') ||
        e.target.closest('[inert]') ||
        e.isComposing
      )
        return
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') {
        if (drawer === 'search') {
          e.preventDefault()
          viewport.current?.focus({ preventScroll: true })
        }
        S(null)
        B(false)
        D('')
        U(false)
        return
      }
      if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        const a = readSelection(viewport.current)
        K({ ...a, target: 'translate', request: uid(), input: !a?.text })
        S(null)
        V('translate')
        return
      }
      if (mod && e.key === 'f') {
        e.preventDefault()
        D('search')
        if (narrow) V('')
        U(false)
        find.input.current?.select()
        return
      }
      if (
        e.target.matches('input,textarea,select') ||
        e.target.isContentEditable ||
        document.querySelector('dialog[open]')
      )
        return
      if (mod && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault()
        e.key === '0' ? Z(1) : zoomBy(e.key === '-' ? -0.15 : 0.15)
      }
      if (mod && e.key === 'z') {
        e.preventDefault()
        undoMark()
      }
      if (e.altKey && e.key === 'ArrowLeft') prev()
      if (mod && /^[1-4]$/.test(e.key)) {
        e.preventDefault()
        toggle(Object.keys(dock)[+e.key - 1])
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  function picked() {
    if (box || !viewport.current) return
    let s = readSelection(viewport.current)
    S(s)
    if (s) {
      let pg = pages[s.page - 1],
        i = pg?.body.indexOf(s.text.slice(0, 24))
      if (i >= 0 && !s.pageBreaks) {
        s.before = pg.body.slice(Math.max(0, i - 150), i)
        s.after = pg.body.slice(i + s.text.length, i + s.text.length + 150)
      }
      // Auto lookup never contacts a model or changes the user’s selection.
      // In single-pane layouts, do not obscure the source on a selection gesture.
      if (pref.lensAuto && !narrow && (!panel || panel === 'translate') && s.text.length <= 4000) {
        K({ ...s, target: 'translate', request: uid(), automatic: true })
        V('translate')
      } else K(s)
    }
  }
  function sendTo(k, s = selection) {
    S(null)
    K({ ...s, target: k, request: uid() })
    V(k)
    if (k !== 'translate') getSelection().removeAllRanges()
    else M(s)
  }
  async function capture(rect) {
    B(false)
    let image = (await renderImage(pdf, rect.page, 2, rect)).toDataURL()
    sendTo('vision', { image, rect, page: rect.page, text: 'p. ' + rect.page })
  }
  const scan = usePageRecognition({ pdf, id, page, pages, data, update: G, panel, drawer, show: D })
  const ocrPage = scan.pending
  const dock = {
    translate: [Languages, t('双语透镜', 'Translation'), t('双语翻译', 'Translate')],
    note: [NotebookPen, t('灵感便笺', 'Notes'), t('便笺', 'Notes')],
    chat: [MessagesSquare, t('研读助手', 'Ask AI'), t('论文问答', 'Ask AI')],
    vision: [ScanSearch, t('论文视界', 'Figures & evidence'), t('图表与证据', 'Figures & evidence')],
  }
  // Readers who use one pane should not pay for hidden editors.
  // Once opened, keep each mounted for drafts and in-flight requests.
  const started = useRef(new Set())
  if (panel) started.current.add(panel)
  const indexed = useMemo(() => pages.filter(Boolean).length, [pages]),
    results = drawer !== 'toc'
      ? []
      : toc.length
        ? toc
        : pages.map((p, i) => ({ num: i + 1, title: p?.body.slice(0, 56) || '…' }))
  const visible = panel && (full || narrow)
  const hovered = hover && !hover.numeric && !hover.ocrActive && (hover.rects?.length || !pages[hover.page - 1]?.ocrActive)
    ? [
        {
          rects: hover.rects?.length
            ? hover.rects
            : [
                {
                  page: hover.page,
                  x: hover.x ?? 0.07,
                  y: hover.y,
                  w: hover.w ?? Math.min(0.82, 1 - (hover.x || 0.07)),
                  h: Math.max(0.02, (hover.bottom || hover.y) - hover.y + 0.01),
                },
              ],
          color: '#efbb63',
        },
      ]
    : []
  const visibleMarks = hovered.length ? [...marks, ...hovered] : marks
  const ctx = {
    paused,
    paper,
    id,
    pdf,
    page,
    pages,
    panel,
    records,
    save,
    go,
    patch,
    focus,
    sendTo,
    hover,
    setHover: M,
    setPanel: V,
    setFocus: K,
    position: current,
    viewport,
    zoom,
    change,
    marks,
  }
  useLayoutEffect(() => {
    if (error) reveal?.()
  }, [error, reveal])
  function retryDoc() {
    Err('')
    stopped.current = false
    J(false)
    hasLoaded.current = false
    Retry((x) => x + 1)
  }
  return (
    <Reading.Provider value={ctx}>
      <header className="top readerTop">
        <Btn icon={ArrowLeft} label={t('返回书桌', 'Back to desk')} onClick={home} />
        <span className="brand">PaperViz</span>
        <ChevronRight size={14} />
        <span className="paperTitle" title={labels.heading(heading)}>{labels.heading(heading)}</span>
        <span className="grow" />
        {pdf && indexed < pages.length && (
          <Btn
            label={paused ? t('继续索引', 'Resume indexing') : t('暂停索引', 'Pause indexing')}
            onClick={() => {
              if (paused) retryDoc()
              else stopped.current = true
            }}
          >
            {paused ? '▶' : 'Ⅱ'} {indexed}/{pages.length}
          </Btn>
        )}
        <Btn icon={Fullscreen} label={t('全屏', 'Fullscreen')} onClick={() => call('fullscreen')} />
        {tools}
      </header>
      <main className="workspace" ref={container}>
        <section
          className={drawer === 'ocr' ? 'original ocr-active' : drawer === 'search' ? 'original find-active' : 'original'}
          style={{
            width: visible ? 0 : panel ? (workspace - 84) * split : '',
            flex: !panel ? 1 : 'none',
            visibility: visible ? 'hidden' : 'visible',
          }}
        >
          <div className="bar pv-read-bar" role="group" aria-label={t('阅读工具', 'Reading tools')}>
            <div className="row">
              {undo.length > 0 && (
                <Btn icon={Undo2} label={t('撤销标注', 'Undo mark')} onClick={undoMark} />
              )}
              <Btn
                className="pv-outline-main"
                icon={PanelLeft}
                label={t('目录', 'Outline')}
                active={drawer === 'toc'}
                onClick={() => D(drawer === 'toc' ? '' : 'toc')}
              />
              <Btn
                icon={Search}
                label={t('查找', 'Search')}
                active={drawer === 'search'}
                onClick={() => D(drawer === 'search' ? '' : 'search')}
              />
            </div>
            <PageNavigation pdf={pdf} pages={pages} page={page} go={go} />
            <div className="row">
              <ReadingMenu
                label={t('缩放', 'Zoom')}
                trigger={
                  <>
                    <span className="zoom-value">{Math.round(zoom * 100)}%</span>
                    <ChevronDown />
                  </>
                }
              >
                {(close) => (
                  <>
                    <Btn
                      icon={Plus}
                      disabled={zoom >= 3}
                      onClick={() => zoomBy(0.15)}
                      label={t('放大', 'Zoom in')}
                    >
                      {t('放大', 'Zoom in')}
                      <kbd>{modKey}+</kbd>
                    </Btn>
                    <Btn
                      icon={Minus}
                      disabled={zoom <= 0.45}
                      onClick={() => zoomBy(-0.15)}
                      label={t('缩小', 'Zoom out')}
                    >
                      {t('缩小', 'Zoom out')}
                      <kbd>{modKey}−</kbd>
                    </Btn>
                    <hr />
                    <Btn
                      icon={MoveHorizontal}
                      label={t('适宽', 'Fit width')}
                      onClick={() => {
                        close()
                        Z(1)
                      }}
                    >
                      {t('适宽', 'Fit width')}
                      <kbd>{modKey}0</kbd>
                    </Btn>
                    {[0.75, 1.25, 1.5, 2].map((v) => (
                      <Btn
                        key={v}
                        onClick={() => {
                          close()
                          Z(v)
                        }}
                        active={zoom === v}
                      >
                        <span style={{ width: 16 }} />
                        {v * 100}%{zoom === v && <Check className="chosen" />}
                      </Btn>
                    ))}
                  </>
                )}
              </ReadingMenu>
              <ReadingMenu
                label={t('更多阅读工具', 'More reading tools')}
                icon={MoreHorizontal}
                active={!!box || !!ocrPage}
              >
                {(close) => (
                  <>
                    <Btn
                      className="pv-outline-compact"
                      icon={PanelLeft}
                      active={drawer === 'toc'}
                      onClick={() => {
                        close()
                        D(drawer === 'toc' ? '' : 'toc')
                      }}
                    >
                      {t('目录', 'Outline')}
                    </Btn>
                    <Btn
                      icon={Undo2}
                      disabled={!history.length}
                      label={t('跳转前的位置', 'Previous location')}
                      onClick={() => {
                        close()
                        prev()
                      }}
                    >
                      {t('跳转前的位置', 'Previous location')}
                      <kbd>{modKey === '⌘' ? '⌥' : 'Alt+'}←</kbd>
                    </Btn>
                    <hr />
                    <Btn
                      icon={SquareDashedMousePointer}
                      active={!!box}
                      onClick={() => {
                        close()
                        B(!box)
                      }}
                    >
                      {box ? t('退出框选', 'Exit capture') : t('框选图表', 'Capture figure')}
                    </Btn>
                    <Btn
                      icon={ScanText}
                      active={!!ocrPage}
                      disabled={scan.saving || (!pages[page - 1] && !ocrPage)}
                      onClick={() => {
                        close()
                        scan.command()
                      }}
                    >
                      {scan.label}
                    </Btn>
                  </>
                )}
              </ReadingMenu>
            </div>
          </div>
          {drawer === 'search' ? (
            <PaperFind
              search={find}
              visit={visit}
              close={() => D('')}
              progress={indexed < pages.length ? indexed + ' / ' + pages.length : ''}
            />
          ) : drawer && (
            <div className="drawer scroll">
              <div className="row">
                <h3>
                  {drawer === 'ocr' ? 'OCR' : t('目录', 'Outline')}
                </h3>
                <span className="grow" />
                <Btn icon={X} label={t('关闭', 'Close')} onClick={() => D('')} />
              </div>
              {drawer === 'ocr' ? (
                <OcrReview
                  scan={scan}
                  quote={(source) => {
                    D('')
                    sendTo('note', source)
                  }}
                />
              ) : (
                results.map((a, i) => (
                  <button
                    className="result"
                    key={i}
                    onClick={() => go(a.num)}
                  >
                    <b>{a.num}</b>
                    {a.title}
                  </button>
                ))
              )}
            </div>
          )}
          <div
            className="viewport scroll"
            tabIndex={0}
            ref={viewport}
            onScroll={scroll}
            onMouseUp={picked}
            onKeyUp={(e) => e.shiftKey && picked()}
            onMouseDown={() => S(null)}
            onDragStart={(e) => {
              const s = readSelection(viewport.current)
              if (s) e.dataTransfer.setData('application/x-pv', JSON.stringify(s))
            }}
          >
            {error ? (
              <div className="empty">
                <p>{error}</p>
                <input
                  type="password"
                  placeholder={t('如有密码，请输入', 'Password if required')}
                  value={pass}
                  onChange={(e) => Password(e.target.value)}
                />
                <Btn onClick={retryDoc}>{t('重试', 'Try again')}</Btn>
                <Btn
                  onClick={async () => {
                    if (await call('relink', { id })) retryDoc()
                  }}
                >
                  {t('重新关联原件', 'Relink original')}
                </Btn>
              </div>
            ) : !pdf ? (
              <div className="empty">{t('正在打开…', 'Opening…')}</div>
            ) : (
              <div
                className="stack"
                style={{ width: w, height: offsets.at(-1)?.top + offsets.at(-1)?.h + 24 }}
              >
                {offsets.slice(start, end).map((r, j) => {
                  let num = start + j + 1
                  return (
                    <div className="slot" key={num} style={{ top: r.top }}>
                      <Page
                        pdf={pdf}
                        num={num}
                        width={w}
                        estimate={r.h}
                        reveal={num === page && !openingWide ? reveal : undefined}
                        measured={pages[num - 1] ? undefined : measured}
                        matches={find.results?.groups?.get(num)}
                        selected={find.active?.page.num === num ? find.active : null}
                        locateMatch={find.locate}
                        marks={visibleMarks}
                        valueTarget={hover?.numeric && hover.page === num ? hover : null}
                        navigate={navigate}
                        boxing={!!box}
                        onBox={box ? capture : undefined}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          {pdf && pages[page - 1] && !pages[page - 1].body.trim() && (
            <button className="scanHint" disabled={!!ocrPage || scan.saving} onClick={scan.command}>
              {ocrPage
                ? 'OCR…'
                : scan.canReview
                  ? scan.label
                  : t('没有文字层，离线识别本页', 'No text layer · Run local OCR')}
            </button>
          )}
        </section>
        {selection && (
          <div
            className="selection row"
            role="group"
            aria-label={t('选段操作', 'Selection actions')}
            style={{
              top: Math.max(62, selection.top - 54),
              left: Math.max(8, Math.min(innerWidth - 640, selection.left - 310)),
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {['#ffc634', '#77cd99', '#ff8899'].map((color, i) => (
              <button
                className="swatch"
                key={color}
                style={{ background: color }}
                aria-label={t(
                  ['金色高亮', '绿色高亮', '粉色高亮'][i],
                  ['Gold highlight', 'Green highlight', 'Pink highlight'][i],
                )}
                onClick={() => change([...marks, { ...selection, color, id: uid() }])}
              />
            ))}
            <Btn
              icon={Underline}
              label={t('下划线', 'Underline')}
              onClick={() =>
                change([...marks, { ...selection, underline: true, color: '#a02a18', id: uid() }])
              }
            />
            <Btn
              icon={Eraser}
              label={t('擦除', 'Erase')}
              onClick={() =>
                change(
                  marks.filter(
                    (m) =>
                      !m.rects.some((a) =>
                        selection.rects.some(
                          (b) =>
                            a.page === b.page &&
                            a.x < b.x + b.w &&
                            b.x < a.x + a.w &&
                            a.y < b.y + b.h &&
                            b.y < a.y + a.h,
                        ),
                      ),
                  ),
                )
              }
            />
            <Btn icon={Quote} label={t('引用到便笺', 'Quote in notes')} onClick={() => sendTo('note')}>{t('引用', 'Quote')}</Btn>
            <Btn
              icon={Languages}
              label={t('翻译选段', 'Translate selection')}
              onClick={() => sendTo('translate')}
            >{t('翻译', 'Translate')}</Btn>
            <Btn
              icon={ScanSearch}
              label={t('在视界中查看', 'Open in Vision')}
              onClick={() => sendTo('vision')}
            />
            <Btn icon={MessagesSquare} label={t('提问', 'Ask')} onClick={() => sendTo('chat')} />
            <Btn
              icon={Copy}
              label={t('复制', 'Copy')}
              onClick={async () => {
                await navigator.clipboard.writeText(selection.text)
                S(null)
                toast(t('已复制', 'Copied'))
              }}
            />
            <Btn
              icon={Share2}
              label={t('授权代理读取该选段', 'Share selection with agent')}
              onClick={async () => {
                if (selection.sourcePages?.length > 1)
                  return toast(t('请在同一页内划选后再授权。', 'Select a passage on a single page to share it.'))
                try {
                  const { page, text, rects } = selection
                  await call('connect.share', { paper: id, page, text, rects })
                  toast(
                    config.agent
                      ? t(
                          '已分享本段至退出应用。可在设置中撤回。',
                          'Passage shared until quit. Clear in Settings.',
                        )
                      : t(
                          '已选好本段。可在退出前到设置中启用本机接口。',
                          'Passage ready until quit. Enable local tools in Settings.',
                        ),
                  )
                  S(null)
                } catch (e) {
                  toast(e)
                }
              }}
            />
          </div>
        )}
        {panel && !visible && (
          <div
            role="separator"
            className="split"
            aria-label={t('调整分栏', 'Resize panes')}
            aria-valuemin={32}
            aria-valuemax={68}
            aria-valuenow={Math.round(split * 100)}
            aria-orientation="vertical"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                const step = e.key === 'ArrowLeft' ? -0.03 : 0.03
                W((value) => Math.min(0.68, Math.max(0.32, value + step)))
              } else if (e.key === 'Home' || e.key === 'End') {
                e.preventDefault()
                W(e.key === 'Home' ? 0.32 : 0.68)
              }
            }}
            onDoubleClick={() => W(0.49)}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                W(Math.max(0.32, Math.min(0.68, e.clientX / (workspace - 84))))
            }}
          />
        )}
        {pdf && (
          <aside className="side" hidden={!panel}>
            <header className="bar">
              {panel === 'translate' ? (
                <div id="pv-tr-controls" style={{ flex: 1, minWidth: 0 }} />
              ) : (
                <h3>{dock[panel]?.[1]}</h3>
              )}
              <span className="grow" />
              {!narrow && (
                <Btn
                  label={t('切换面板大小', 'Resize workspace')}
                  icon={full ? Minimize2 : Maximize2}
                  onClick={() => U(!full)}
                />
              )}
              <Btn icon={X} label={t('收起', 'Close pane')} onClick={() => toggle(panel)} />
            </header>
            {started.current.has('translate') && <Translation />}
            {started.current.has('note') && <EntryGate kind="note">{Notes}</EntryGate>}
            {started.current.has('chat') && <EntryGate kind="chat">{Chat}</EntryGate>}
            {started.current.has('vision') && <Vision />}
          </aside>
        )}
        <ReaderDock dock={dock} panel={panel} disabled={!pdf} toggle={toggle} />
      </main>
    </Reading.Provider>
  )
}


function ReaderDock({ dock, panel, disabled, toggle }) {
  const { t } = useApp()
  const [tip, show] = useState('')
  const delay = useRef()
  function dismiss() {
    clearTimeout(delay.current)
    show('')
  }
  useEffect(() => () => clearTimeout(delay.current), [])
  useEffect(() => {
    if (!tip) return
    function escape(e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        dismiss()
      }
    }
    document.addEventListener('keydown', escape, true)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', dismiss)
    }
  }, [tip])
  return (
    <nav className="dock" aria-label={t('阅读面板', 'Reading panels')}>
      {Object.entries(dock).map(([k, [Icon, label, caption]], i) => (
        <div
          key={k}
          className="dock-item"
          onPointerEnter={(e) => {
            if (disabled || e.pointerType === 'touch') return
            dismiss()
            delay.current = setTimeout(() => show(k), 260)
          }}
          onPointerLeave={dismiss}
        >
          <Btn
            data-tool={k}
            title={undefined}
            aria-keyshortcuts={(modKey === '⌘' ? 'Meta+' : 'Control+') + (i + 1)}
            aria-describedby={tip === k ? 'dock-hint' : undefined}
            icon={Icon}
            active={panel === k}
            label={label}
            disabled={disabled}
            onFocus={(e) => {
              if (e.target.matches(':focus-visible')) {
                dismiss()
                show(k)
              }
            }}
            onBlur={dismiss}
            onClick={() => {
              dismiss()
              toggle(k)
            }}
          />
          {tip === k && !disabled && (
            <span id="dock-hint" role="tooltip">
              {caption}<kbd>{modKey}{i + 1}</kbd>
            </span>
          )}
        </div>
      ))}
    </nav>
  )
}
