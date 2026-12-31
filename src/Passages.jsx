import React, { useState, useLayoutEffect, useEffect, useRef } from 'react'
import {
  BookmarkPlus,
  BookOpen,
  NotebookPen,
  Check,
  Copy,
  Search,
  X,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'
import { call, Modal, Btn, useApp } from './ui'
import { editionLabels } from '../desktop/edition-labels.cjs'
import { createSearchQueue } from './search-queue'
import './passages.css'
const key = (r) => JSON.stringify([r.paper, r.page, r.block, excerpt(r)])
const excerpt = (r) => r.left + r.match + r.right
function quote(r, labels) {
  const protect = (s) => s.replace(/[\\[\]<>*_#`|]/g, '\\$&').replace(/\s+/g, ' ')
  return (
    '> ' +
    protect(excerpt(r)) +
    '\n\n[' +
    protect(labels.heading(r)) +
    ' · p. ' +
    r.page +
    '](paperviz://open/' +
    r.paper +
    '?page=' +
    r.page +
    '&text=' +
    encodeURIComponent(r.match).replaceAll('(', '%28').replaceAll(')', '%29') +
    ')'
  )
}
export default function Passages({ state, close, visit }) {
  const { t, lang, noteCreated } = useApp()
  const [saved, setSaved] = useState()
  const [refresh, reload] = useState(0)
  const [searchQueue] = useState(createSearchQueue)
  const stale = useRef(false)
  const [copying, setCopying] = useState(false)
  const [saving, setSaving] = useState(false)
  const [text, T] = useState(state.current.query),
    [pin, B] = useState(state.current.pin)
  const [data, D] = useState([]),
    [focus, F] = useState(0),
    [busy, L] = useState(true),
    [start, S] = useState(0),
    [err, E] = useState(''),
    [copied, C] = useState(false)
  const field = useRef(),
    results = useRef(),
    timer = useRef()
  const labels = React.useMemo(() => editionLabels([...data, ...pin]), [data, pin])
  const q = text.trim()
  const focusBack = () => field.current?.focus({ preventScroll: true })
  useLayoutEffect(() => {
    field.current.focus()
    field.current.select()
    return () => clearTimeout(timer.current)
  }, [])
  useEffect(() => {
    state.current.query = text
    let alive = true
    D([])
    F(0)
    L(true)
    E('')
    if (!q) {
      L(false)
      return
    }
    searchQueue.schedule(q, async () => {
      try {
        const rows = await call('passages', { q, offset: start, reading: true })
        if (alive) {
          D(rows)
          results.current.scrollTop = 0
        }
      } catch (e) {
        if (alive) E(e.message)
      } finally {
        if (alive) L(false)
      }
    })
    return () => {
      alive = false
      searchQueue.cancel()
    }
  }, [text, start, refresh])
  useLayoutEffect(() => {
    state.current.pin = pin
  }, [pin])
  const identity = JSON.stringify(pin.map(key))
  useEffect(() => {
    C(false)
    setSaved(null)
    E('')
  }, [identity])
  async function copy() {
    if (copying) return
    setCopying(true)
    E('')
    const current = () => field.current && state.current.pin === pin
    let verified = false
    try {
      const names = await call('pair.citations', { hits: pin })
      if (!current()) return
      const latest = pin.map((hit, i) => ({ ...hit, ...names[i] }))
      const captions = editionLabels([...data, ...latest])
      verified = true
      await navigator.clipboard.writeText(latest.map((r) => quote(r, captions)).join('\n\n'))
      if (!current()) return
      B(latest)
      D((rows) =>
        rows.map((r) => {
          const i = pin.findIndex((hit) => hit.paper === r.paper)
          return i < 0 ? r : { ...r, ...names[i] }
        }),
      )
      C(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => C(false), 1900)
    } catch (e) {
      if (!current()) return
      C(false)
      if (!verified) stale.current = true
      E(
        verified
          ? t('复制失败，请允许访问剪贴板', 'Clipboard unavailable')
          : t(
              '原文已变化或暂时无法核对。请移除旧选段，重新查找。',
              'Source changed or unavailable. Remove the passage and search again.',
            ),
      )
    } finally {
      setCopying(false)
    }
  }
  async function compare() {
    if (saving) return
    setSaving(true)
    E('')
    try {
      if (saved) {
        const source = pin.find((hit) => hit.paper === saved.owner)
        await visit(source, saved, () => !!field.current && state.current.pin === pin)
      } else {
        const row = await call('pair.note', { hits: pin, lang })
        if (row.created) noteCreated()
        if (state.current.pin === pin) setSaved(row)
      }
    } catch (e) {
      if (state.current.pin === pin)
        E(e.message.replace(/^Error invoking remote method 'call': Error: /, ''))
    } finally {
      setSaving(false)
    }
  }
  const rows = data.slice(0, 40)
  function move(i) {
    F(i)
    results.current.querySelector('[data-rank="' + i + '"]')?.scrollIntoView({ block: 'nearest' })
  }
  function toggle(r) {
    if (stale.current) {
      stale.current = false
      reload((n) => n + 1)
    }
    if (pin.some((p) => key(p) === key(r))) B(pin.filter((p) => key(p) !== key(r)))
    else if (pin.length < 2) B([...pin, r])
  }
  function keydown(e) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (!rows.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      move((focus + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
    }
    if (e.key === 'Enter' && rows[focus]) {
      e.preventDefault()
      if (e.shiftKey) toggle(rows[focus])
      else visit(rows[focus])
    }
  }
  function piece(r) {
    return (
      <>
        <small>
          <strong title={labels.heading(r)}>{labels.heading(r)}</strong> · p. {r.page}
        </small>
        <span>
          {r.left}
          <mark>{r.match}</mark>
          {r.right}
        </span>
      </>
    )
  }
  return (
    <Modal wide title={t('跨篇对读', 'Compare passages')} close={close}>
      <div className="passages">
        <div className="pass-find">
          <Search size={18} />
          <input
            type="search"
            role="combobox"
            aria-haspopup="grid"
            autoComplete="off"
            aria-expanded={!!rows.length}
            aria-controls="pass-list"
            aria-activedescendant={rows[focus] ? 'hit-' + focus : undefined}
            maxLength={180}
            ref={field}
            value={text}
            placeholder={t('输入术语或原文，查找整座书库', 'Find a term or phrase across your library')}
            aria-label={t('检索论文原文', 'Search original passages')}
            aria-description={t(
              '上下键选择，回车打开，Shift 加回车保留一段，最多可留两段。',
              'Use arrows to select, Enter to open, Shift and Enter to keep up to two passages.',
            )}
            onKeyDown={keydown}
            onChange={(e) => {
              T(e.target.value)
              S(0)
            }}
          />
        </div>
        {!!pin.length && (
          <div className="pass-tray">
            {pin.map((r, i) => (
              <div className="pass-card" key={key(r)}>
                <button onClick={() => visit(r)}>{piece(r)}</button>
                <Btn
                  label={t('移除第', 'Remove passage ') + (i + 1) + t('段', '')}
                  icon={X}
                  onClick={() => {
                    toggle(r)
                    focusBack()
                  }}
                />
              </div>
            ))}
            {pin.length === 1 && (
              <div className="pass-invite">
                <BookmarkPlus size={20} />
                {t('换个关键词，或再选一段来对读', 'Change your search or save a second passage')}
              </div>
            )}
          </div>
        )}
        <div className="pass-line">
          <small role="status">
            {err ||
              (!q
                ? t('只搜索本地已索引的原文', 'Searches locally indexed pages only')
                : busy
                  ? t('查找中…', 'Searching…')
                  : rows.length
                    ? start +
                      1 +
                      ' – ' +
                      (start + rows.length) +
                      t(' 页 · 每页首处', ' · First match per page')
                    : t('未找到原文，试试更短的词', 'No matches. Try a shorter phrase.'))}
          </small>
          <span className="grow" />
          {start > 0 && (
            <Btn
              icon={ChevronLeft}
              label={t('前一组', 'Previous results')}
              onClick={() => {
                field.current.focus()
                S(start - 40)
              }}
            />
          )}
          {data.length > 40 && (
            <Btn
              icon={ChevronRight}
              label={t('后一组', 'More results')}
              onClick={() => {
                field.current.focus()
                S(start + 40)
              }}
            />
          )}
          {pin.length > 0 && (
            <Btn
              className={pin.length === 1 ? 'primary' : 'pass-copy'}
              label={copied ? t('已复制', 'Copied') : t('复制原文和出处', 'Copy with citations')}
              icon={copied ? Check : Copy}
              disabled={copying || saving}
              onClick={copy}
            >
              <span>{copied ? t('已复制', 'Copied') : t('复制原文和出处', 'Copy with citations')}</span>
            </Btn>
          )}
          {pin.length === 2 && (
            <Btn
              className="primary"
              icon={saved ? Check : NotebookPen}
              disabled={saving || copying}
              onClick={compare}
            >
              {saved ? t('打开便笺', 'Open note') : t('存为对读便笺', 'Save as note')}
            </Btn>
          )}
        </div>
        <div ref={results} className="pass-hits scroll">
          {!q && !pin.length && (
            <div className="pass-once">
              <BookOpen size={30} />
              <b>{t('同一个词，在不同论文里如何使用？', 'How do different papers use the same term?')}</b>
              <p>
                {t(
                  '留住两段原文，核对语境。点任一段返回原页。',
                  'Keep two passages together. Open either to check the original.',
                )}
              </p>
            </div>
          )}
          <div role="grid" id="pass-list" aria-label={t('原文匹配', 'Source matches')}>
            {rows.map((r, i) => {
              const saved = pin.some((p) => key(p) === key(r))
              return (
                <div key={key(r)} className="pass-hit" role="row" data-rank={i} data-current={i === focus}>
                  <div
                    role="gridcell"
                    className="pass-source"
                    id={'hit-' + i}
                    aria-selected={focus === i}
                    onClick={() => visit(r)}
                  >
                    {piece(r)}
                  </div>
                  <div role="gridcell">
                    <Btn
                      icon={saved ? Check : BookmarkPlus}
                      active={saved}
                      disabled={pin.length === 2 && !saved}
                      label={
                        (saved ? t('移除', 'Remove') : t('留作对读', 'Save for comparison')) +
                        ' · ' +
                        labels.heading(r) +
                        ' p. ' +
                        r.page
                      }
                      onClick={() => toggle(r)}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <small className="pass-keys">
          {saved
            ? saved.created
              ? t(
                  '已保存。可在两段原文所属论文的便笺中查阅。',
                  'Saved. Find the note in the source papers’ notes.',
                )
              : t('这组引文已保存。保留了你之前的编辑。', 'Already saved. Your edits are intact.')
            : t(
                '↑ ↓ 选择　↵ 原页　⇧ ↵ 留作对读　·　临时选段退出后清空',
                '↑ ↓ Select　↵ Open　⇧ ↵ Keep　·　Temporary selections clear on quit',
              )}
        </small>
      </div>
    </Modal>
  )
}
