import React, { useState, useMemo, useEffect, useRef } from 'react'
import {
  Pin,
  PinOff,
  Expand,
  Undo2,
  MessagesSquare,
  Quote,
  ZoomIn,
  ZoomOut,
  ArrowUpRight,
  ArrowLeftRight,
  Calculator,
  ChevronRight,
  ChevronLeft,
  Scan,
  PanelsTopLeft,
  MoreHorizontal,
  X,
  File,
  Highlighter,
} from 'lucide-react'
import { useReading } from './reading-context'
import { Btn, call, useApp, uid, Modal } from './ui'
import { VisionMentions, VisionCaption } from './VisionText'
import { renderImage, readingGeometry } from './Pdf'
import { catalogue, tags, targetFor, labelsIn, textMatches, cropURL, figureEvidence } from './vision-index'
import { measurements, subtract } from './measure'
import { VisionIndex } from './VisionIndex'
import { ReadingMenu } from './ReadingMenu'
import { createPreviewLoader } from './vision-preview'
import { usePreviewGestures } from './vision-gestures'
import './vision.css'
const entire = { x: 0, y: 0, w: 1, h: 1 }
const percent = (v) => v * 100 + '%'
const position = (r) => ({
  left: percent(r.x),
  top: percent(r.y),
  width: percent(r.w),
  height: percent(r.h),
})
const localRect = (r, f) => ({ x: (r.x - f.x) / f.w, y: (r.y - f.y) / f.h, w: r.w / f.w, h: r.h / f.h })
const asRect = (l) => ({ x: l.x, y: l.y, w: l.w, h: l.bottom - l.y })
// One Tab stop per diagram or table. Arrow keys follow PDF reading order.
function ImageTargets({ parts, page, values, frame, active, chooseCell, selectClip }) {
  const { t } = useApp()
  const { setHover } = useReading()
  const [index, focus] = useState(0)
  const cursor = Math.min(index, parts.length - 1)
  function navigate(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    let to
    if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = parts.length - 1
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = Math.max(0, cursor - 1)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = Math.min(parts.length - 1, cursor + 1)
    else return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.children[to]?.focus()
  }
  return (
    <div
      className="v-targets"
      role="group"
      onKeyDown={navigate}
      aria-label={values ? t('表格数值', 'Table values') : t('图中文字', 'Figure labels')}
      aria-description={t(
        '按方向键切换，回车选择，Tab 离开。',
        'Move with arrow keys, press Enter to select, or Tab to leave.',
      )}
    >
      {parts.map((c, i) => {
        const n = values?.indexOf(c) ?? -1
        const hover = () => setHover({ ...c, page })
        return (
          <button
            type="button"
            key={i}
            tabIndex={i === cursor ? 0 : -1}
            className={'v-spot' + (values ? ' v-cell' : active === c ? ' here' : '')}
            aria-pressed={values ? n >= 0 : active === c}
            data-index={values ? n : undefined}
            style={position(localRect(asRect(c), frame))}
            title={c.text}
            aria-label={
              values
                ? t('数值 ', 'Value ') + c.text + ' · ' + (i + 1)
                : t('查找原文中的 ', 'Locate ') + c.text
            }
            onClick={() => (values ? chooseCell(c) : selectClip(c))}
            onFocus={(e) => {
              focus(i)
              if (!values && e.target.matches(':focus-visible')) hover()
            }}
            onBlur={values ? undefined : () => setHover()}
            onMouseEnter={values ? undefined : hover}
            onMouseLeave={values ? undefined : () => setHover()}
          >
            {n >= 0 && <i>{n ? 'B' : 'A'}</i>}
          </button>
        )
      })}
    </div>
  )
}

export function Vision() {
  const {
    panel,
    pdf,
    id,
    page,
    pages,
    focus,
    save,
    records,
    sendTo,
    go,
    setHover,
    marks,
    change,
    position: reading,
  } = useReading()
  const { t, toast, lib, refresh, open } = useApp()
  const [item, setItem] = useState(),
    [pins, I] = useState(records.pins?.[0]?.items || []),
    [removed, rememberRemoval] = useState(null),
    [savedName, setSavedName] = useState('')
  const [kind, K] = useState('all'),
    [loading, B] = useState(false),
    [enlarged, E] = useState(false),
    [label, F] = useState('')
  const [full, wide] = useState(false),
    [region, R] = useState(),
    [picking, pick] = useState(false),
    [active, A] = useState(),
    [diff, compare] = useState(),
    [saving, setSaving] = useState(false)
  const [problem, error] = useState(null),
    [step, walk] = useState(-1)
  const request = useRef(0),
    pending = useRef(),
    pinBusy = useRef(false),
    root = useRef(),
    last = useRef()
  const visible = panel === 'vision'
  const data = useMemo(
    () => (visible ? catalogue(pages) : { entries: [], mentions: new Map(), blocks: [] }),
    [pages, visible],
  )
  const preview = useMemo(
    () =>
      createPreviewLoader({
        backtrack: true,
        render: (num, signal) => renderImage(pdf, num, 2, undefined, signal),
        geometry: (num) => readingGeometry(pdf, num),
      }),
    [pdf],
  )
  const targets = data.entries
  const names = {
    all: t('全部条目', 'All sources'),
    fig: t('图', 'Figures'),
    table: t('表', 'Tables'),
    eq: t('公式', 'Equations'),
    ref: t('参考文献', 'References'),
  }
  const choices = useMemo(
    () => (kind === 'all' ? targets : targets.filter((a) => a.kind === kind)),
    [targets, kind],
  )
  const other = item && item.paper !== id
  const links = other || !item ? [] : data.mentions.get(item.tag) || []
  const frame = full ? entire : item?.area || entire
  const hits = useMemo(
    () => (active ? textMatches(data.blocks, active.text, item) : []),
    [data.blocks, active, item],
  )
  const clips = useMemo(
    () => (item?.lines && item.area ? labelsIn(item, item.area, item.lines) : []),
    [item],
  )
  const labels = useMemo(() => Array.from(new Map(clips.map((c) => [c.text, c])).values()), [clips])
  const cells = useMemo(() => measurements(item), [item])
  const [values, setValues] = useState(null)
  const difference = values?.length === 2 ? subtract(values[0].text, values[1].text) : null
  const verification =
    difference && values.every((c) => cells.includes(c)) && !other
      ? t('本地复算', 'Local check') +
        ' · ' +
        values[0].text +
        ' − ' +
        values[1].text +
        ' = ' +
        difference.text +
        (difference.points ? t(' 个百分点', ' percentage points') : '')
      : ''
  const image = item?.image
  const visual = full ? item?.original : image
  const aspect =
    item?.area && item?.canvas && !full
      ? (item.area.w * item.canvas.width) / (item.area.h * item.canvas.height)
      : 0
  const bounds = region || frame
  const gesture = usePreviewGestures({
    frame,
    picking,
    cancel,
    commit: (area) => {
      R(area)
      pick(false)
      setHover({ rects: [{ ...area, page: item.page }] })
    },
  })
  const { scale, zoom } = gesture
  function cancel() {
    R()
    pick(false)
    A()
    walk(-1)
    setValues(null)
    gesture.end()
    setHover()
  }
  function clearSelection() {
    cancel()
    gesture.crop.current?.focus({ preventScroll: true })
  }
  function chooseCell(c) {
    const next = values.includes(c)
      ? values.filter((v) => v !== c)
      : values.length === 2
        ? [c]
        : [...values, c]
    setValues(next)
    setHover(next.length ? { rects: next.map((r) => ({ ...asRect(r), page: item.page })) } : undefined)
  }
  async function show(b) {
    if (!b) return
    const ticket = ++request.current
    const current = () => ticket === request.current
    pending.current = b.key
    B(true)
    error(null)
    try {
      // Keep old source, caption and controls in sync until the replacement is ready.
      if (b.image) preview.clear()
      const selected = b.image
        ? { ...b, paper: b.paper || id, area: b.rect || null }
        : await preview.load(b, current)
      if (!selected || !current()) return
      gesture.reset()
      F('')
      setSavedName('')
      cancel()
      wide(false)
      compare()
      E(false)
      setItem({ ...selected, paper: selected.paper || id })
      if (root.current) root.current.scrollTop = 0
    } catch (e) {
      if (current()) error({ message: String(e.message || e), source: b })
    } finally {
      if (current()) {
        pending.current = undefined
        B(false)
      }
    }
  }
  function move(delta) {
    if (!choices.length) return
    const pos = choices.findIndex((c) => c.key === (pending.current || item?.key))
    const from = pos < 0 && delta < 0 ? 0 : pos
    show(choices[(from + delta + choices.length) % choices.length])
  }
  function togglePage() {
    if (loading || !item?.canvas || !item.area) return
    if (!full && !item.original) {
      try {
        const original = item.canvas.toDataURL('image/png')
        if (original === 'data:,') throw Error(t('原页图像不可用', 'Source image unavailable'))
        setItem({ ...item, original })
      } catch (e) {
        error({ message: String(e.message || e) })
        return
      }
    }
    error(null)
    wide(!full)
    gesture.reset()
    cancel()
  }
  function toggleRegion() {
    cancel()
    pick(!picking)
    gesture.crop.current?.focus({ preventScroll: true })
  }
  useEffect(
    () => () => {
      request.current++
      preview.clear()
    },
    [preview],
  )
  useEffect(() => {
    if (panel !== 'vision') return
    if (focus?.target === 'vision' && last.current !== focus.request) {
      const target = targetFor(targets, focus.text || '', focus.page || page)
      if (!target && !focus.image && !targets.length && pages.filter(Boolean).length !== pdf.numPages)
        return
      last.current = focus.request
      if (kind !== 'all' && kind !== target?.kind) K('all')
      show(focus.image ? focus : target || { page: focus.page || page, text: focus.text || 'p. ' + page })
    } else if (!item && !loading && !problem && targets.length) {
      const around =
        pages[page - 1]?.blocks.filter(
          (b) => b.bottom > reading.current.offset && b.y < reading.current.offset + 0.46,
        ) || []
      const seen = new Set(around.flatMap((b) => [...tags(b.text)]))
      show(
        targets.find((b) => seen.has(b.tag) && b.kind === 'fig') ||
          targets.find((b) => b.kind === 'fig') ||
          targets.find((b) => b.kind === 'table') ||
          targets[0],
      )
    }
  }, [panel, focus, targets])
  useEffect(() => {
    if (panel !== 'vision') {
      request.current++
      pending.current = undefined
      B(false)
      preview.clear()
      for (const layer of root.current?.querySelectorAll(':popover-open') || []) layer.hidePopover()
      E(false)
      compare()
      rememberRemoval(null)
      // A checked pair can be quoted and then questioned without reselecting it.
      if (verification) {
        gesture.end()
        setHover()
      } else cancel()
    }
  }, [panel])
  function selectClip(c) {
    A(c)
    R(asRect(c))
    pick(false)
    walk(-1)
    setHover({ ...c, page: item.page })
  }
  function shortcuts(e) {
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.nativeEvent.isComposing ||
      e.target.closest('input,textarea,select,[contenteditable],dialog,:popover-open') ||
      root.current?.querySelector(':popover-open,dialog[open]')
    )
      return
    let handled = true
    const disclosure = e.target.closest('details[open]')
    if (e.key === 'Escape' && disclosure) {
      disclosure.open = false
      disclosure.querySelector('summary')?.focus({ preventScroll: true })
    } else if (e.key === '[') move(-1)
    else if (e.key === ']') move(1)
    else if (!item || loading) return
    else if (e.key === 'Escape' && (picking || region || values)) clearSelection()
    else if (e.key === '0') zoom(1)
    else if (e.key === '+' || e.key === '=') zoom(scale + 0.4)
    else if (e.key === '-') zoom(scale - 0.4)
    else if (e.key === 'r' && item.canvas && !e.repeat) toggleRegion()
    else handled = false
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  function selected(purpose = 'display', name = savedName) {
    // Keep the bitmap in sync with the visible page or the user's explicit crop.
    const r = region || frame
    const fragment = item.canvas && region ? cropURL(item.canvas, region) : visual
    const imageScope = region
      ? 'region'
      : full
        ? 'page'
        : item.imageScope || (item.area ? 'figure' : 'page')
    // Legacy pins had one editable title. Only trust a fresh source match or a separately saved caption.
    const legacy = item.id && !Object.hasOwn(item, 'sourceText')
    const matched = legacy && item.tag && targets.filter((v) => v.tag === item.tag && v.page === item.page)
    const caption = legacy
      ? matched?.length === 1
        ? matched[0].text
        : ''
      : (item.sourceText ?? (item.canvas && item.kind ? item.text : ''))
    const labelInFigure = active?.text || item.labelInFigure || ''
    const source = caption || labelInFigure || 'p. ' + item.page
    const pinTitle = name || item.pinTitle || (legacy ? item.text : '')
    const title = pinTitle || [labelInFigure, caption].filter(Boolean).join(' · ') || source
    const check =
      verification &&
      verification +
        t('。请核对表头、单位和实验条件。', '. Verify headings, units and experimental conditions.')
    const detail = [labelInFigure, caption, check, pinTitle && t('我的图名 · ', 'Pin title · ') + pinTitle]
      .filter(Boolean)
      .join('\n')
    return {
      page: item.page,
      paper: item.paper,
      y: r?.y ?? item.y,
      text: purpose === 'pin' ? title : detail || source,
      source,
      sourceText: caption,
      pinTitle,
      labelInFigure,
      kind: item.kind,
      tag: item.tag,
      rect: r,
      image: fragment,
      imageScope,
    }
  }
  async function writePin(action) {
    if (pinBusy.current || loading) return
    pinBusy.current = true
    setSaving(true)
    try {
      await action()
    } catch (e) {
      toast(String(e.message || e))
    } finally {
      pinBusy.current = false
      setSaving(false)
    }
  }
  async function pin(name = savedName) {
    const ticket = request.current
    const nextPin = { ...selected('pin', name), id: uid() }
    const next = [
      nextPin,
      ...pins.filter(
        (v) =>
          v.text !== nextPin.text ||
          v.page !== nextPin.page ||
          JSON.stringify(v.rect) !== JSON.stringify(nextPin.rect),
      ),
    ]
    await save('pins', { items: next })
    I(next)
    rememberRemoval(null)
    if (ticket === request.current) setSavedName(name)
    await call('setting', { key: 'pin', value: nextPin })
    await refresh()
    toast(t('已固定，可带到下一篇对读', 'Pinned for cross-paper reading'))
  }
  async function unpin(p) {
    const next = pins.filter((v) => v.id !== p.id)
    await save('pins', { items: next })
    I(next)
    const current = lib.pin?.id === p.id
    rememberRemoval({ pin: p, index: pins.indexOf(p), current })
    if (current) {
      await call('setting', { key: 'pin', value: null })
      await refresh()
    }
  }
  async function undoUnpin() {
    if (!removed) return
    const next = pins.slice()
    next.splice(removed.index, 0, removed.pin)
    await save('pins', { items: next })
    I(next)
    rememberRemoval(null)
    if (removed.current && !lib.pin) {
      await call('setting', { key: 'pin', value: removed.pin })
      await refresh()
    }
    toast(t('已恢复固定图。', 'Pin restored.'))
  }
  async function openSource(v, y = v.y ?? 0) {
    if (v.paper === id) return go(v.page, y)
    try {
      await open(await call('open', { id: v.paper }), v)
    } catch (e) {
      toast(e)
    }
  }
  function ask() {
    if (loading || other || picking || (values && !verification)) return
    const evidence = figureEvidence(selected(), active ? hits : links, id, pdf.numPages)
    if (!evidence) return toast(t('请先返回原论文', 'Open the original paper first'))
    sendTo('chat', {
      ...evidence,
      figureQuestion: !verification,
      question: verification
        ? verification +
          t(
            '。请回到原表，逐项核对两个数的行列、单位和可比性。若有重复值或证据不足，请说明，勿推断显著性。',
            '. Check the rows, columns, units and comparability in the source table. Flag repeated values or insufficient evidence. Do not infer significance.',
          )
        : t(
            '结合所选原图和原文，解释其作用和上下游关系。逐项注明页码，分清作者陈述和推断，缺少证据时不要补全。',
            'Explain the selected region using the original labels and text. Cite pages, separate author statements from inference and identify gaps.',
          ),
    })
  }
  function stepTo(n) {
    const list = active ? hits : links
    const i = (n + list.length) % list.length,
      b = list[i]
    if (!b) return
    walk(i)
    setHover(b)
    go(b.page, Math.max(0, b.y - 0.08), true, b.text, Number(b.key.split('-')[1]))
  }
  const startRect = region ? localRect(region, frame) : null
  const previous = lib.pin && lib.pin.paper !== id ? lib.pin : null
  const pinsAll = previous ? [previous, ...pins] : pins
  const pinDisabled = saving || other || picking || !!values || loading
  const imageTools = (close) => (
    <>
      {item?.canvas && item.area && (
        <Btn
          className="v-entire"
          icon={File}
          active={full}
          disabled={loading}
          label={t('查看完整页', 'Show full page')}
          title={full ? t('返回图表', 'Return to figure') : t('查看完整页', 'Show full page')}
          onClick={togglePage}
        >
          <span>{full ? t('返回图表', 'Crop') : t('整页', 'Page')}</span>
        </Btn>
      )}
      <Btn
        icon={ZoomOut}
        label={t('缩小', 'Zoom out')}
        aria-keyshortcuts="-"
        disabled={scale <= 1 || loading}
        onClick={() => zoom(scale - 0.4)}
      />
      <Btn
        icon={ZoomIn}
        label={t('放大', 'Zoom in')}
        aria-keyshortcuts="+"
        disabled={scale >= 4 || loading}
        onClick={() => zoom(scale + 0.4)}
      />
      <Btn
        icon={Expand}
        disabled={loading}
        label={t('查看大图', 'Enlarge')}
        onClick={() => {
          close?.()
          E(true)
        }}
      />
    </>
  )
  return (
    <div
      className="pane scroll vision"
      hidden={!visible}
      ref={root}
      onKeyDown={shortcuts}
      aria-busy={loading}
    >
      <div className="controls v-tools v-header">
        {choices.length > 1 && (
          <Btn
            icon={ChevronLeft}
            aria-keyshortcuts="["
            label={t('上一条线索', 'Previous source')}
            onClick={() => move(-1)}
          />
        )}
        <VisionIndex
          {...{ item, choices, targets, names, kind, show, page }}
          setKind={K}
          total={pdf.numPages}
        />
        {choices.length > 1 && (
          <Btn
            icon={ChevronRight}
            aria-keyshortcuts="]"
            label={t('下一条线索', 'Next source')}
            onClick={() => move(1)}
          />
        )}
        <span className="grow" />
        {item && (
          <>
            <span className="v-secondary" data-open={full || scale > 1}>
              {imageTools()}
            </span>
            <ReadingMenu label={t('图表选项', 'Figure options')} icon={MoreHorizontal} form>
              {(close) => (
                <>
                  <div className="v-compact-tools">{imageTools(close)}</div>
                  <div className="v-ident">
                    <b>
                      {item.label || t('原件', 'Source')} · p. {item.page}
                    </b>
                    <span>
                      {other
                        ? t('其他论文', 'Another paper')
                        : item.area && !full
                          ? t('建议范围', 'Suggested crop')
                          : t('原页', 'Full page')}
                    </span>
                  </div>
                  {!other && (
                    <form
                      className="v-name"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!pinDisabled) {
                          writePin(() => pin(label.trim()))
                          close()
                        }
                      }}
                    >
                      <input
                        value={label}
                        className="v-field"
                        placeholder={t('给固定图起个名字（可选）', 'Optional pin title')}
                        aria-label={t('修正图题再固定', 'Correct caption before pinning')}
                        aria-description={t(
                          '仅修改个人图名，保留原题注。',
                          'Name this pin without changing the original caption.',
                        )}
                        onChange={(e) => F(e.target.value)}
                      />
                      <Btn type="submit" icon={Pin} disabled={pinDisabled}>
                        {t('按名称固定', 'Pin with title')}
                      </Btn>
                    </form>
                  )}
                  <div className="v-keys">
                    <span>
                      {t('切换', 'Move')} <kbd>[ ]</kbd>
                    </span>
                    <span>
                      {t('缩放', 'Zoom')} <kbd>− + 0</kbd>
                    </span>
                    {item.canvas && (
                      <span>
                        {t('框选', 'Select')} <kbd>R</kbd>
                      </span>
                    )}
                  </div>
                </>
              )}
            </ReadingMenu>
          </>
        )}
      </div>
      {loading && (
        <small role="status" className={item ? 'v-loading' : 'v-empty'}>
          {t('正在读取原图…', 'Opening the source…')}
        </small>
      )}
      {!item && !loading && !problem && (
        <section className="v-empty">
          <p>
            {t(
              '还没有识别到图表。可直接预览本页，在图中框选一段。',
              'No figures identified yet. Preview this page to select a region.',
            )}
          </p>
          <Btn onClick={() => show({ page, text: 'p. ' + page })}>
            {t('预览本页', 'Preview this page')} · {page}
          </Btn>
        </section>
      )}
      {problem && (
        <div className="warn v-error" role="alert">
          <span>
            {t('无法读取原图。', 'Could not open this source. ')}
            {problem.message}
          </span>
          <Btn onClick={() => (problem.source ? show(problem.source) : togglePage())}>
            {t('重试', 'Retry')}
          </Btn>
        </div>
      )}
      {item && (
        <div className="v-body" inert={loading}>
          <div
            className="crop scroll"
            role="region"
            tabIndex={0}
            aria-label={t('图表预览', 'Figure preview')}
            ref={gesture.crop}
          >
            <div
              ref={gesture.stage}
              className={'v-stage' + (picking ? ' picking' : '') + (scale > 1 ? ' zoomed' : '')}
              data-selection={!!values || !!region}
              style={{
                width: scale * 100 + '%',
                maxWidth: aspect >= 1.75 && scale === 1 ? 'max(72%,' + aspect * 38.8 + 'vh)' : undefined,
                marginInline: 'auto',
              }}
              {...gesture.handlers}
            >
              <img
                src={visual}
                alt={item.text}
                draggable={false}
                style={{
                  width: '100%',
                  aspectRatio: aspect || (item.canvas ? item.canvas.width / item.canvas.height : undefined),
                }}
                onClick={() => {
                  if (!picking && !region && !values) E(true)
                }}
              />
              {!picking && (values || clips.length > 0) && (
                <ImageTargets
                  key={item.key + (values ? '-cells' : '-labels')}
                  parts={values ? cells : clips}
                  page={item.page}
                  {...{ values, frame, active, chooseCell, selectClip }}
                />
              )}
              {picking && (
                <svg className="v-guide" aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none">
                  <rect ref={gesture.overlay} width="1" height="1" vectorEffect="non-scaling-stroke" />
                </svg>
              )}
              {startRect && <div className="v-selection" style={position(startRect)} />}
            </div>
          </div>
          <div className="v-origin">
            <VisionCaption key={item.key || item.id || item.page} text={item.text} />
            <Btn
              className="v-source"
              label={t('去原页', 'Go to') + ' · ' + item.page}
              onClick={() => openSource(item, bounds.y ?? item.y ?? 0)}
            >
              {other ? t('其他论文', 'Other paper') + ' · ' : ''}
              {t('第 ' + item.page + ' 页', 'p. ' + item.page)}
              <ArrowUpRight size={14} />
            </Btn>
          </div>
          {!other && (
            <div className="controls v-actions" data-detail={!!region || cells.length > 1}>
              <Btn
                className="v-ask"
                icon={MessagesSquare}
                disabled={picking || (!!values && !verification)}
                label={t('问图表', 'Ask about figure')}
                aria-description={t(
                  '将图片和原文放入研读助手，确认后再发送。',
                  'Prepare a draft with the image and source passages. Review before sending.',
                )}
                onClick={ask}
              >
                {t('问 AI', 'Ask AI')}
              </Btn>
              <Btn
                className="v-quote"
                icon={Quote}
                disabled={picking || (!!values && !verification)}
                label={t('引用到便笺', 'Quote in notes')}
                onClick={() => sendTo('note', selected('note'))}
              >
                <span className="v-wide">{t('引用到便笺', 'Quote in notes')}</span>
                <span className="v-short">{t('引用', 'Quote')}</span>
              </Btn>
              <span className="grow" />
              {cells.length > 1 && !region && (
                <Btn
                  className="v-check"
                  label={t('核算', 'Check values')}
                  icon={Calculator}
                  active={!!values}
                  onClick={(event) => {
                    cancel()
                    if (values) return
                    setValues([])
                    if (event.detail === 0) {
                      const trigger = event.currentTarget
                      requestAnimationFrame(() => {
                        if (document.activeElement === trigger)
                          gesture.stage.current?.querySelector('.v-cell')?.focus()
                      })
                    }
                  }}
                >
                  <span className="v-wide">{t('核算', 'Check values')}</span>
                  <span className="v-short">{t('核算', 'Check')}</span>
                </Btn>
              )}
              {item.canvas && !region && (
                <Btn
                  icon={Scan}
                  active={picking}
                  label={t('框选图中局部', 'Select a region')}
                  aria-keyshortcuts="R"
                  onClick={toggleRegion}
                >
                  <span className="v-optional">{t('框选', 'Select')}</span>
                </Btn>
              )}
              {region && <Btn icon={X} label={t('清除区域', 'Clear region')} onClick={clearSelection} />}
              {region && (
                <Btn
                  icon={Highlighter}
                  disabled={picking || !!values}
                  label={t('在原页标注', 'Mark on source')}
                  onClick={() => {
                    change([
                      ...marks,
                      { id: uid(), rects: [{ ...region, page: item.page }], color: '#fbe99d' },
                    ])
                    toast(t('已在原页标注，可以撤销', 'Marked on source. Undo is available.'))
                  }}
                />
              )}
              <Btn
                className="v-pin"
                icon={Pin}
                disabled={pinDisabled}
                label={t('固定', 'Pin')}
                onClick={() => writePin(pin)}
              />
            </div>
          )}
          {values && (
            <section className="v-math" aria-live="polite">
              <div>
                <span>A</span> <b>{values[0]?.text || '…'}</b> − <span>B</span>
                <b>{values[1]?.text || '…'}</b>
                {difference && (
                  <strong>
                    = {difference.text}
                    {difference.points ? t(' 个百分点', ' pp') : ''}
                  </strong>
                )}
                {values.length === 2 && (
                  <Btn
                    icon={ArrowLeftRight}
                    label={t('交换两数', 'Swap values')}
                    onClick={() => setValues([...values].reverse())}
                  />
                )}
              </div>
              <p>
                {values.length < 2
                  ? t(
                      '在表内选两个标出的数字。请先核对列标题与单位。',
                      'Choose two highlighted numbers. Check the column headings and units.',
                    )
                  : !difference
                    ? t('百分数与普通数不能直接相减。', 'Choose two percentages or two plain numbers.')
                    : t(
                        '仅按原表所选数值计算，未判断统计显著性或因果关系。',
                        'Arithmetic on the selected values only. No significance or causal test.',
                      )}
              </p>
            </section>
          )}
          {picking && (
            <p className="v-tip">
              {t(
                '在图上拖出要核对的区域。按 Esc 退出。',
                'Drag on the source to select. Press Esc to cancel.',
              )}
            </p>
          )}
          <VisionMentions
            key={item.key || item.id || item.page}
            {...{ item, active, step, stepTo, selectClip }}
            labels={values || picking ? [] : labels}
            matches={active ? hits : links}
            other={other}
          />
        </div>
      )}
      {(pinsAll.length > 0 || removed) && (
        <details className="v-pins">
          <summary>
            {t('固定的证据', 'Pinned evidence')} · {pinsAll.length}
          </summary>
          {removed && (
            <div className="row v-unpin" role="status">
              <span>{t('已取消固定。', 'Unpinned.')}</span>
              <Btn icon={Undo2} disabled={saving} onClick={() => writePin(undoUnpin)}>
                {t('撤销', 'Undo')}
              </Btn>
            </div>
          )}
          {pinsAll.map((p) => (
            <div key={p.id} className="row">
              <Btn icon={Pin} title={p.text} onClick={() => show(p)}>
                {p.paper !== id ? t('上篇固定图', 'Previous pin') + ' · ' : ''}
                {p.text.length > 38 ? p.text.slice(0, 38) + '…' : p.text}
              </Btn>
              <span className="grow" />
              {item && item.id !== p.id && (
                <Btn
                  icon={PanelsTopLeft}
                  disabled={loading}
                  label={t('并排比较', 'Compare side by side')}
                  onClick={() => compare(p)}
                />
              )}
              {p.paper === id && (
                <Btn
                  icon={PinOff}
                  label={t('取消固定', 'Unpin')}
                  disabled={saving || loading}
                  onClick={() => writePin(() => unpin(p))}
                />
              )}
            </div>
          ))}
        </details>
      )}
      {enlarged && (
        <Modal wide title={item.text.slice(0, 105)} close={() => E(false)}>
          <img src={visual} alt={item.text} />
        </Modal>
      )}
      {diff && (
        <Modal wide title={t('证据对读', 'Compare evidence')} close={() => compare()}>
          <div className="v-comparison">
            {[selected(), diff].map((v, i) => (
              <figure key={i}>
                <img src={v.image} alt={v.text} />
                <figcaption>{v.text}</figcaption>
                <Btn
                  icon={ArrowUpRight}
                  onClick={() => {
                    compare()
                    openSource(v)
                  }}
                >
                  {t('原件', 'Original')} · {v.page}
                </Btn>
              </figure>
            ))}
          </div>
          <p>
            {t(
              '原图各自缩放以适合窗口。比较数值前请核对单位、基准和实验条件。',
              'Images fit independently. Check units, baselines and conditions before comparing values.',
            )}
          </p>
        </Modal>
      )}
    </div>
  )
}
