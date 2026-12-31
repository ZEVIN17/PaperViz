import React, { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Copy,
  CornerDownLeft,
  FileDown,
  Languages,
  MessagesSquare,
  MoreHorizontal,
  Quote,
  RotateCw,
  Search,
  Settings2,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { Btn, useApp, call, uid } from './ui'
import { multiPageText, selectionPages } from './selection-pages'
import { translationService } from './translation-service'
import { useReading } from './reading-context'
import { ReadingMenu } from './ReadingMenu'
import {
  classify,
  normalize,
  keyOf,
  markdown,
  answerText,
  readLog,
  retain,
  sourceFor,
  suggest,
} from './lens.js'
import { responseIssue } from './translation-integrity'
import { passageReason } from './translation-session'
import './lens.css'
const speechOk = (t) => t.length < 97 && /^[A-Za-zÀ-ž]+(?:[ ’'.-][A-Za-zÀ-ž]+)*$/.test(t)
const tag = {
  word: ['单词', 'Word'],
  phrase: ['词组', 'Phrase'],
  sentence: ['句子', 'Sentence'],
  passage: ['段落', 'Passage'],
  abbr: ['缩写', 'Abbreviation'],
  formula: ['符号', 'Notation'],
}
function nearText(context, text) {
  const i = context.toLowerCase().indexOf(text.toLowerCase())
  return i < 0 ? (
    context
  ) : (
    <>
      {context.slice(0, i)}
      <mark>{context.slice(i, i + text.length)}</mark>
      {context.slice(i + text.length)}
    </>
  )
}
export function LensSwitch({ mode, onChange, busy, t }) {
  const choose = (v, e) => {
    if (v !== mode) onChange(v)
    if (e) e.currentTarget.querySelector('[data-mode="' + v + '"]').focus()
  }
  return (
    <div
      role="group"
      className="lens-switch"
      aria-label={t('双语透镜', 'Bilingual Lens')}
      data-show={mode}
      onKeyDown={(e) => {
        if (!e.altKey && !e.metaKey && !e.ctrlKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault()
          choose(e.key === 'ArrowLeft' ? 'words' : 'paper', e)
        }
      }}
    >
      <Btn active={mode === 'words'} data-mode="words" onClick={() => choose('words')}>
        {t('词句', 'Words')}
      </Btn>
      <Btn active={mode === 'paper'} data-mode="paper" data-running={busy} onClick={() => choose('paper')}>
        {t('全文', 'Paper')}
      </Btn>
    </div>
  )
}
export function Lens({ all, tr, active, menu, showWords, handoff }) {
  const { page, pages, paper, records, focus, id, save, go, sendTo, setHover, panel } = useReading()
  const { lib, pref, set, t, lang, toast, config: c, settings, open } = useApp()
  const previous = records.history?.find((x) => x.id === 'lens-v1')
  const [entries, Entries] = useState(() => readLog(previous))
  const items = useRef(entries || []),
    alive = useRef(true),
    current = useRef(new Map()),
    listing = useRef(),
    last = useRef(),
    input = useRef(),
    list = useRef()
  const [draft, Draft] = useState(''),
    [notice, Notify] = useState(''),
    [marks, Marks] = useState(),
    [listingStars, ListingStars] = useState(false),
    [exporting, Exporting] = useState(false),
    [grant, Assist] = useState(null),
    [pinFilter, Filter] = useState(''),
    [speaking, Speaking] = useState()
  const [expanded, Expand] = useState()
  const currentSuggestions = useMemo(() => suggest(pages[page - 1]), [pages[page - 1]])
  const service = useMemo(() => translationService(c, t), [c, t])
  const provider = service.name
  const route = service.key
  const permission = useRef(null)
  const assisted = !!grant && grant.route === route
  const activeRoute = useRef(route)
  activeRoute.current = route
  const phrase = t('查单词、短语或句子', 'Look up a word, phrase or sentence')
  const update = (next) => {
    if (!alive.current || entries === null) return
    const fresh = retain(next)
    items.current = fresh
    Entries(fresh)
    const stable = fresh.map(({ pending, error, ...e }) => e)
    save('history', { entries: stable }, 'lens-v1').catch(() =>
      Notify(t('暂时无法保存查询记录，请先导出。', 'Cannot save history. Export a copy first.')),
    )
  }
  const patch = (key, values) => {
    if (items.current.some((e) => e.id === key))
      update(items.current.map((e) => (e.id === key ? { ...e, ...values } : e)))
  }
  const cancel = (key) => {
    const job = current.current.get(key)
    current.current.delete(key)
    if (job?.request) call('connect.stop', { id: job.request }).catch(() => {})
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      for (const key of current.current.keys()) cancel(key)
      if (lib.platform === 'darwin') call('lens.stop').catch(() => {})
      else window.speechSynthesis?.cancel()
    }
  }, [])
  function allowMisses(enabled) {
    // Each opt-in is distinct. A lookup still waiting for the local
    // dictionary cannot inherit permission granted after it started.
    permission.current = enabled ? { route } : null
    Assist(permission.current)
    if (!enabled) {
      for (const [key, job] of current.current) {
        if (!job.automatic) continue
        cancel(key)
        patch(key, { pending: '' })
      }
    }
  }
  useLayoutEffect(() => {
    permission.current = null
    Assist(null)
    for (const [key, job] of current.current)
      if (job.request) {
        cancel(key)
        patch(key, {
          pending: '',
          error: t('连接已变更，请重新确认。', 'Provider changed. Review and retry.'),
        })
      }
  }, [route])
  useLayoutEffect(() => {
    if (!active || !input.current) return
    const el = input.current
    el.style.height = 'auto'
    el.style.height = Math.min(158, el.scrollHeight + 2) + 'px'
  }, [active, marks ? pinFilter : draft])
  useEffect(() => {
    if (!active || focus?.target !== 'translate' || focus.request === last.current) return
    last.current = focus.request
    if (focus.input) {
      dismissListing()
      Marks(undefined)
      Filter('')
      requestAnimationFrame(() => input.current?.focus())
      return
    }
    if (focus.text) {
      Draft('')
      lookup(focus.text, focus)
    }
  }, [focus, active])
  async function model(e, task, automatic = false) {
    if (!c.translationReady) {
      settings('ai')
      return
    }
    if (current.current.has(e.id) || !alive.current || activeRoute.current !== route) return
    const request = uid()
    current.current.set(e.id, { request, automatic })
    patch(e.id, { pending: task, error: '' })
    const lang =
      task === 'explain'
        ? pref.lang || document.documentElement.lang
        : /[\u3400-\u9fff]/u.test(e.text)
          ? 'en'
          : 'zh'
    try {
      const raw = await call('connect.translate', {
        id: request,
        provider: c.translation,
        lang,
        text: e.text,
        context: e.onlySelection && task === 'translate' ? '' : e.context || '',
        lens: task,
        expected: service.expected,
      })
      if (current.current.get(e.id)?.request !== request || activeRoute.current !== route) return
      const value = typeof raw === 'string' ? raw.trim() : ''
      const issue = task === 'translate' && responseIssue(e.text, value)
      if (issue) throw Error(passageReason(issue, t) + t('，请重试。', '. Please retry.'))
      const by = [provider, service.expected.model].filter(Boolean).join(' · ')
      patch(e.id, {
        pending: '',
        ...(task === 'explain'
          ? { explanation: value, explainedBy: by }
          : { answer: value, from: 'ai', by }),
      })
    } catch (err) {
      if (current.current.get(e.id)?.request === request)
        patch(e.id, {
          pending: '',
          error: err.message.replace(/^Error invoking remote method '[^']+': Error: /, '').slice(0, 220),
          retry: task,
        })
    } finally {
      if (current.current.get(e.id)?.request === request) current.current.delete(e.id)
    }
  }
  async function lookup(raw, selection, force = false) {
    const kind = classify(raw),
      text = normalize(raw)
    if (kind === 'empty' || entries === null) return
    if (kind === 'long') {
      Notify(t('一次可查 4,000 个字符，请缩短选段。', 'Choose a shorter passage, up to 4,000 characters.'))
      return
    }
    dismissListing()
    Notify('')
    Marks(undefined)
    Filter('')
    Expand(null)
    if (list.current) list.current.scrollTop = 0
    const loc = sourceFor(text, selection, selection?.page || page, all, tr)
    const key = JSON.stringify([
      keyOf(text),
      loc.page,
      Math.round(loc.y * 1000),
      loc.context || '',
      ...(loc.sourcePages || []),
    ])
    const old = items.current.find(
      (e) =>
        e.key === key ||
        (e.page === loc.page &&
          !e.pageBreaks &&
          !loc.pageBreaks &&
          keyOf(e.text) === keyOf(text) &&
          e.context === loc.context &&
          (!selection || !e.rects?.length)),
    )
    const row = {
      ...old,
      ...loc,
      ...(!selection && old?.rects?.length ? { rects: old.rects, source: old.source, y: old.y } : {}),
      key,
      text,
      id: old?.id || uid(),
      time: Date.now(),
      kind,
    }
    const place = (e) => update([e, ...items.current.filter((x) => x.id !== row.id)])
    if (old && (current.current.has(old.id) || (!force && (old.answer || old.explanation) && !old.error))) {
      place({ ...row, parallel: loc.parallel || old.parallel })
      return
    }
    if (loc.exact) {
      place({ ...row, answer: loc.exact, from: 'page', error: '', pending: '' })
      return
    }
    if (kind === 'formula') {
      place({
        ...row,
        answer: t(
          '保留原式。字母或符号的具体含义需要根据作者的定义核对。',
          'Notation kept intact. Check the author’s definition of each symbol.',
        ),
        from: 'notation',
      })
      return
    }
    const job = {}
    current.current.set(row.id, job)
    place({ ...row, pending: 'local', error: '' })
    let hit,
      issue = ''
    try {
      if (['word', 'phrase', 'abbr'].includes(kind) && text.length <= 120)
        hit = await call('lens.word', { text })
    } catch {
      issue = t('本地词典暂时不可用。', 'Local dictionary unavailable.')
    }
    if (!alive.current || current.current.get(row.id) !== job) return
    current.current.delete(row.id)
    if (hit?.meanings?.length) {
      patch(row.id, {
        answer: hit.meanings.slice(0, 12).join('\n'),
        phonetic: hit.phonetic || '',
        head: hit.head,
        from: 'lexicon',
        credit: hit.source,
        pending: '',
        error: '',
      })
    } else {
      patch(row.id, { pending: '', error: issue })
      if (
        !selection?.automatic &&
        assisted &&
        permission.current === grant &&
        c.translationReady &&
        !old?.answer &&
        kind !== 'abbr' &&
        !issue
      )
        model(row, 'translate', true)
    }
  }
  async function say(e) {
    if (speaking === e.id) {
      Speaking()
      lib.platform === 'darwin' ? await call('lens.stop') : window.speechSynthesis?.cancel()
      return
    }
    Speaking(e.id)
    const ended = () => Speaking((old) => (old === e.id ? undefined : old))
    const fail = () => {
      ended()
      toast(t('没有可用的本机英语语音。', 'No local English voice is available.'))
    }
    if (lib.platform === 'darwin') {
      const ok = await call('lens.say', { text: e.text }).catch(() => false)
      if (!ok)
        Speaking((old) => {
          if (old === e.id) queueMicrotask(fail)
          return old
        })
      else ended()
    } else {
      const v = window.speechSynthesis?.getVoices().find((v) => v.localService && /^en/i.test(v.lang))
      if (!v) {
        fail()
        return
      }
      const u = new SpeechSynthesisUtterance(e.text)
      u.voice = v
      u.onend = ended
      u.onerror = fail
      speechSynthesis.cancel()
      speechSynthesis.speak(u)
    }
  }
  function dismissListing() {
    if (listing.current) {
      listing.current = null
      ListingStars(false)
    }
  }
  useLayoutEffect(() => {
    if (!active) dismissListing()
  }, [active])
  const stale = !!marks && marks.q !== pinFilter
  useEffect(() => {
    if (!active || !stale) return
    const task = setTimeout(() => favorites(pinFilter), pinFilter ? 120 : 0)
    return () => clearTimeout(task)
  }, [active, stale, pinFilter])
  async function favorites(q = '', offset = 0) {
    if (listing.current) return
    const request = {}
    listing.current = request
    ListingStars(true)
    try {
      const rows = await call('lens.stars', { q, offset })
      if (!alive.current || listing.current !== request) return
      Marks(rows)
      Filter(q)
      Notify('')
      Expand(null)
      if (list.current) list.current.scrollTop = 0
    } catch (e) {
      if (alive.current && listing.current === request) {
        if (marks) Filter(marks.q)
        toast(e)
      }
    } finally {
      if (alive.current && listing.current === request) dismissListing()
    }
  }
  async function locate(e) {
    if (e.paper && e.paper !== id) {
      const doc = await call('open', { id: e.paper })
      if (doc && !doc.deleted) open(doc, { page: e.page, text: e.source || e.text })
      else toast(t('论文不在书库中。', 'Paper unavailable.'))
      return
    }
    go(e.page, Math.max(0, e.y - 0.15))
    const marker = { ...e, rects: e.rects?.length ? e.rects : undefined, bottom: e.y + 0.03 }
    setHover(marker)
    setTimeout(() => setHover((h) => (h === marker ? null : h)), 1550)
  }
  function copyText(e) {
    return [e.text, answerText(e, t), e.explanation && 'AI · ' + e.explanation].filter(Boolean).join('\n')
  }
  async function exportList() {
    if (exporting || stale || listingStars) return
    Exporting(true)
    try {
      const title = marks ? t('收藏的词句', 'Saved entries') : paper.title
      const name = title + ' - Lens.md'
      if (marks) {
        const written = await call('lens.export', { name, q: marks.q, version: marks.version, lang })
        if (written) toast(t('已导出收藏 · ', 'Saved entries exported · ') + written)
      } else {
        const text = markdown(
          items.current.map((e) => ({ ...e, paper: id })),
          title,
          t,
        )
        if (await call('export', { name, text })) toast(t('已保存 Markdown', 'Markdown saved'))
      }
    } catch (e) {
      toast(e)
    } finally {
      if (alive.current) Exporting(false)
    }
  }
  const menuItems = (
    <ReadingMenu label={t('词句设置', 'Lookup settings')} icon={Settings2} form>
      {(close) => (
        <>
          <label>
            <span>{t('划选后自动查词', 'Look up on selection')}</span>
            <input
              type="checkbox"
              checked={!!pref.lensAuto}
              onChange={(e) => set({ lensAuto: e.target.checked })}
            />
          </label>
          <small>{t('仅查本机，保留原文选区。', 'Local only. Keeps your selection.')}</small>
          <label>
            <span>{t('本次允许模型补译', 'Use model for misses this session')}</span>
            <input
              type="checkbox"
              disabled={!c.translationReady}
              checked={assisted}
              onChange={(e) => allowMisses(e.target.checked)}
            />
          </label>
          <small className="pv-destination">
            {service.target
              ? t('主动查询未命中时，词句和上下文发到 ', 'Manual misses send text and context to ') +
                service.target +
                ' · ' +
                service.caution
              : t('请先选择翻译服务。', 'Choose a translation provider first.')}
          </small>
          <Btn
            icon={ArrowUpRight}
            onClick={() => {
              close()
              settings('ai')
            }}
          >
            {c.translationReady ? provider : t('连接翻译服务', 'Connect a provider')}
          </Btn>
          <Btn
            icon={FileDown}
            disabled={exporting || stale || listingStars || !(marks ? marks.count : entries?.length)}
            onClick={() => {
              close()
              exportList()
            }}
          >
            {marks
              ? (marks.q.trim()
                  ? t('导出筛选结果', 'Export matches')
                  : t('导出全部收藏', 'Export all saved')) +
                ' · ' +
                marks.count
              : t('导出 Markdown', 'Export Markdown')}
          </Btn>
          <Btn
            icon={Trash2}
            disabled={!entries?.length}
            onClick={() => {
              close()
              if (confirm(t('清除本篇未收藏的记录？', 'Clear unsaved lookups for this paper?'))) {
                items.current.filter((x) => !x.star).forEach((x) => cancel(x.id))
                update(items.current.filter((x) => x.star))
              }
            }}
          >
            {t('清除未收藏记录', 'Clear unsaved lookups')}
          </Btn>
          <small>{t('本地词典数据', 'Offline dictionary data')} · CC BY-SA 4.0</small>
        </>
      )}
    </ReadingMenu>
  )
  const visible = marks ? (stale ? [] : marks.items) : entries
  const needle = marks ? pinFilter : draft
  function reset() {
    dismissListing()
    if (marks) Filter('')
    else Draft('')
    Notify('')
    input.current?.focus()
  }
  return (
    <section
      className="lens-view"
      hidden={!active && !handoff}
      inert={handoff}
      aria-label={t('词句查询', 'Word and passage lookup')}
    >
      {active &&
        menu &&
        createPortal(
          <>
            <span className="grow" />
            <Btn
              icon={Bookmark}
              active={!!marks}
              aria-busy={listingStars}
              aria-disabled={listingStars}
              label={t('跨篇收藏', 'Saved across papers')}
              onClick={() => {
                if (!marks) return favorites()
                dismissListing()
                Marks(undefined)
                Expand(null)
              }}
            />
            {menuItems}
          </>,
          menu,
        )}
      <div className="lens-entry">
        <div className="lens-field">
          <Search size={17} aria-hidden="true" />
          <textarea
            rows={1}
            ref={input}
            spellCheck="false"
            value={needle}
            aria-label={marks ? t('搜索收藏', 'Search saved entries') : phrase}
            placeholder={marks ? t('搜索收藏', 'Search saved entries') : phrase}
            onChange={(e) => {
              dismissListing()
              marks ? Filter(e.target.value) : Draft(e.target.value)
              Notify('')
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.stopPropagation()
                reset()
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (!marks) lookup(draft)
              }
            }}
          />
          {needle && <Btn icon={X} label={t('清空输入', 'Clear query')} onClick={reset} />}
          {!marks && (
            <Btn
              className="lens-go"
              icon={ArrowUp}
              label={t('查询', 'Look up')}
              disabled={!needle.trim()}
              onClick={() => lookup(draft)}
            />
          )}
        </div>
        {marks && (
          <div className="lens-pager">
            <small role="status">
              {stale
                ? t('检索中…', 'Searching…')
                : marks.count
                  ? marks.offset + 1 + '–' + (marks.offset + marks.items.length) + ' / ' + marks.count
                  : '0'}
            </small>
            <span className="grow" />
            {!stale && marks.count > marks.items.length && (
              <>
                <Btn
                  label={t('上一页收藏', 'Previous saved entries')}
                  icon={ChevronLeft}
                  disabled={listingStars || !marks.offset}
                  onClick={() => favorites(marks.q, Math.max(0, marks.offset - 40))}
                />
                <Btn
                  label={t('下一页收藏', 'Next saved entries')}
                  icon={ChevronRight}
                  disabled={listingStars || marks.offset + marks.items.length >= marks.count}
                  onClick={() => favorites(marks.q, marks.offset + marks.items.length)}
                />
              </>
            )}
          </div>
        )}
        {assisted && !marks && (
          <small className="pv-destination">
            {t('未命中时使用 ', 'Misses go to ')}
            {service.target}
          </small>
        )}
        {notice && <p role="alert">{notice}</p>}
        {entries === null && (
          <p role="alert">
            {t(
              '查询记录无法读取。已保护原件，请先备份。',
              'History is damaged. Back up before restoring. The original is protected.',
            )}
          </p>
        )}
      </div>
      <div className="lens-stream scroll" ref={list}>
        {!stale && !visible?.length && (marks || entries !== null) && (
          <div className="lens-empty">
            <div className="lens-ornament" aria-hidden="true">
              <BookOpen size={26} strokeWidth={1.35} />
            </div>
            <h2>
              {marks
                ? needle
                  ? t('没有匹配的收藏', 'No matches')
                  : t('还没有收藏', 'Nothing saved yet')
                : t('从一个词读起', 'Start with a word')}
            </h2>
            <p>
              {marks
                ? t(
                    '用书签收藏词句，在不同论文之间对照。',
                    'Bookmark words or passages to compare them across papers.',
                  )
                : t(
                    '在原文里划选，点翻译。也可以直接在这里输入。',
                    'Select text in the paper and choose Translate, or type here.',
                  )}
            </p>
            {!marks && currentSuggestions.length > 0 && (
              <div className="lens-suggestions">
                <small>
                  {t('来自第 ', 'From page ')}
                  {page}
                  {t(' 页', '')}
                </small>
                <div>
                  {currentSuggestions.map((x) => (
                    <Btn key={x} onClick={() => lookup(x)}>
                      {x}
                    </Btn>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {visible?.map((e, i) => {
          const saved = !!marks
          const long = e.kind === 'passage' || e.text.length > 200
          const key = saved ? e.paper + '/' + e.ordinal : e.id
          const open = expanded === key
          const source =
            e.from === 'page'
              ? t('本篇译文', 'Paper translation')
              : e.from === 'lexicon'
                ? t('本机词典', 'Local dictionary')
                : e.from === 'ai'
                  ? e.by
                  : e.from === 'notation'
                    ? t('符号', 'Notation')
                    : ''
          const href = e.found !== false
          const result = copyText(e)
          const listed = href ? selectionPages(e, saved ? Infinity : pages.length) : []
          const multi = listed.length > 1
          return (
            <article
              key={key}
              className={'lens-result' + (i === 0 ? ' latest' : '')}
              data-kind={e.kind}
              data-origin={e.from}
            >
              <header>
                {href && (
                  <Btn className="lens-page" onClick={() => locate(e)}>
                    {saved && e.title + ' · '}
                    {multi
                      ? 'pp. ' + listed.slice(0, 4).join(', ') + (listed.length > 4 ? '…' : '')
                      : 'p. ' + e.page}
                    <ArrowUpRight size={13} />
                  </Btn>
                )}
                {saved && !href && <small>{e.title}</small>}
                {saved && e.from && (
                  <small>{e.from === 'ai' ? t('AI 译文', 'AI translation') : source}</small>
                )}
                {!saved && (
                  <small title={e.credit}>
                    {[tag[e.kind] && t(...tag[e.kind]), source].filter(Boolean).join(' · ')}
                  </small>
                )}
                <span className="grow" />
                {!saved && (
                  <>
                    {speechOk(e.text) && (
                      <Btn
                        icon={speaking === e.id ? Square : Volume2}
                        label={t('发音', 'Pronounce')}
                        onClick={() => say(e)}
                      />
                    )}
                    <Btn
                      label={t('收藏', 'Save entry')}
                      icon={Bookmark}
                      disabled={!e.answer && !e.explanation}
                      active={!!e.star}
                      onClick={() => patch(e.id, { star: !e.star })}
                    />
                  </>
                )}
              </header>
              <h3 className={long && !open ? 'folded' : ''} data-query>
                {e.text}
              </h3>
              {long && (
                <Btn className="lens-link" onClick={() => Expand(open ? null : key)}>
                  {open ? t('收起原文', 'Collapse source') : t('展开原文', 'Show source')}
                </Btn>
              )}
              {e.phonetic && (
                <div className="lens-phone">
                  {e.head && e.head !== e.text ? e.head + '  ' : ''}
                  {e.phonetic}
                </div>
              )}
              {e.answer && (
                <div className="lens-meaning" data-answer>
                  {e.answer
                    .split('\n')
                    .slice(0, open || saved || e.from !== 'lexicon' ? undefined : 3)
                    .join('\n')}
                </div>
              )}
              {!saved && e.from === 'lexicon' && e.answer.split('\n').length > 3 && (
                <Btn className="lens-link" onClick={() => Expand(open ? null : key)}>
                  {open ? t('收起', 'Less') : t('更多释义', 'More meanings')}
                </Btn>
              )}
              {saved && e.explanation && (
                <p className="lens-analysis">
                  <small>AI</small>
                  {e.explanation}
                </p>
              )}
              {!saved && (
                <>
                  {e.context && normalize(e.context) !== e.text && (
                    <details
                      className="lens-context"
                      open={(i === 0 && !long && (!!e.parallel || e.context.length < 260)) || undefined}
                    >
                      <summary>{t('原文语境', 'In context')}</summary>
                      <p>{nearText(e.context, e.text)}</p>
                      {e.parallel && (
                        <p>
                          <small>{t('所在段译文', 'Surrounding translation')}</small> {e.parallel}
                        </p>
                      )}
                    </details>
                  )}
                  {e.explanation && (
                    <p className="lens-analysis">
                      <small>AI · {e.explainedBy}</small>
                      {e.explanation}
                    </p>
                  )}
                  {!e.pending && !e.answer && !e.explanation && !e.error && !e.parallel && (
                    <p className="lens-miss">
                      {e.kind === 'abbr'
                        ? t(
                            '缩写可能有多种含义，请结合原文核对。',
                            'An abbreviation can have multiple meanings. Check the context.',
                          )
                        : ['sentence','passage'].includes(e.kind)
                          ? t('整句翻译需要模型。请先确认可以分享这段原文。','Sentence translation uses a model. Check that you can share the passage.')
                          : t('本机未找到对应释义。', 'No local definition found.')}
                    </p>
                  )}
                  {e.error && <p role="alert">{e.error}</p>}
                  {e.pending ? (
                    <div className="lens-actions">
                      <small role="status">
                        {e.pending === 'local'
                          ? t('查词中…', 'Looking up…')
                          : t('翻译服务处理中…', 'Waiting for the provider…')}
                      </small>
                      <Btn
                        onClick={() => {
                          cancel(e.id)
                          patch(e.id, { pending: '' })
                        }}
                      >
                        {t('停止查询', 'Stop lookup')}
                      </Btn>
                    </div>
                  ) : (
                    <div className="lens-actions">
                      {e.error ? (
                        <Btn
                          icon={RotateCw}
                          onClick={() => (e.retry ? model(e, e.retry) : lookup(e.text, e, true))}
                        >
                          {t('重试', 'Retry')}
                        </Btn>
                      ) : !c.translationReady ? (
                        <Btn className="lens-link" onClick={() => settings('ai')}>
                          {t('连接模型', 'Connect model')}
                        </Btn>
                      ) : (
                        !e.explanation && (
                          <Btn
                            className="lens-link"
                            icon={Languages}
                            title={
                              service.target +
                              t(' · 发送选段与相邻原文。', ' · Sends the passage and nearby text. ') +
                              service.caution
                            }
                            onClick={() =>
                              model(e, e.answer || e.kind === 'abbr' ? 'explain' : 'translate')
                            }
                          >
                            {e.answer || e.kind === 'abbr'
                              ? t('AI 释义', 'Explain with AI')
                              : t('AI 翻译', 'Translate with AI')}
                          </Btn>
                        )
                      )}
                      <span className="grow" />
                      <Btn
                        icon={Copy}
                        label={t('复制词句', 'Copy entry')}
                        onClick={async () => {
                          await navigator.clipboard.writeText(result)
                          toast(t('已复制', 'Copied'))
                        }}
                      />
                      <Btn
                        icon={Quote}
                        label={t('引用到便笺', 'Quote in notes')}
                        onClick={() =>
                          sendTo('note', {
                            page: e.page,
                            y: e.y,
                            text: (href ? '' : t('查询 · ', 'Lookup · ')) + result,
                            source: href ? e.text : '',
                            noSource: !href,
                            sourcePages: listed,
                            rects: e.rects,
                            ...(multi && { selection: { ...e, text: e.source || e.text } }),
                          })
                        }
                      />
                      <Btn
                        icon={MessagesSquare}
                        label={t('继续追问', 'Ask a follow-up')}
                        onClick={() =>
                          sendTo('chat', {
                            text:
                              (multi
                                ? multiPageText({ ...e, text: e.source || e.text }, listed, lang)
                                : (href ? '[p. ' + e.page + '] ' : '') + e.text) +
                              '\n' +
                              t('查询结果（需核实）', 'Lookup (verify)') +
                              ' · ' +
                              (e.answer || e.explanation || ''),
                            page: e.page,
                            sourcePages: listed,
                            derived: true,
                            noSource: !href,
                            question: href
                              ? t('这在文中是什么意思？', 'What does this mean in the paper?')
                              : t('如何理解这个词的释义？', 'How should I interpret this definition?'),
                          })
                        }
                      />
                      <ReadingMenu icon={MoreHorizontal} label={t('词句操作', 'Entry actions')}>
                        {(close) => (
                          <>
                            <Btn
                              icon={RotateCw}
                              onClick={() => {
                                close()
                                Draft(e.text)
                                input.current.focus()
                                input.current.select()
                              }}
                            >
                              {t('重新编辑', 'Edit query')}
                            </Btn>
                            {lib.platform === 'darwin' && speechOk(e.text) && (
                              <Btn
                                icon={BookOpen}
                                onClick={(event) => {
                                  const title = event.target
                                    .closest('.lens-result')
                                    .querySelector('[data-query]')
                                  close()
                                  getSelection().selectAllChildren(title)
                                  call('lens.system')
                                }}
                              >
                                {t('系统词典', 'Look Up on Mac')}
                              </Btn>
                            )}
                            {c.translationReady &&
                              e.answer &&
                              e.kind !== 'formula' &&
                              e.from !== 'lexicon' && (
                                <Btn
                                  icon={Languages}
                                  onClick={() => {
                                    close()
                                    model(e, 'translate')
                                  }}
                                >
                                  {t('用模型重译', 'Retranslate with AI')}
                                </Btn>
                              )}
                            <Btn
                              icon={Trash2}
                              onClick={() => {
                                close()
                                cancel(e.id)
                                update(items.current.filter((x) => x.id !== e.id))
                              }}
                            >
                              {t('删除记录', 'Delete entry')}
                            </Btn>
                          </>
                        )}
                      </ReadingMenu>
                    </div>
                  )}
                </>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
