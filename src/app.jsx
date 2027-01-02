import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Settings2, Upload, Files, Sun, Moon, Globe2 } from 'lucide-react'
import { AppContext, Btn, call, uid } from './ui'
import { editionLabels } from '../desktop/edition-labels.cjs'
import { useInbox, Inbox, FirstWelcome } from './Inbox'
import Desk from './Desk'
import {useSyncState} from './useSyncState'
import Settings from './Settings'
import Setup from './Setup'
import Passages from './Passages'
import { createSearchQueue } from './search-queue'
import ReaderStage, { loadReader } from './ReaderStage'
import { guardUnsaved, readerTarget } from './entries'
import { handoff } from './read-document'
import { batchParser } from './batch'
import { reconcileTranslations } from './translation-jobs'
import '@fontsource-variable/inter'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource-variable/noto-serif-sc'
import 'lxgw-wenkai-webfont/lxgwwenkai-regular.css'
import './style.css'
import './controls.css'
const inputMode = (mode) => {
  const attrs = document.documentElement.dataset
  if (attrs.input !== mode) attrs.input = mode
}
window.addEventListener('pointerdown', () => inputMode('pointer'), true)
window.addEventListener(
  'keydown',
  (e) => {
    // Navigation changes how we show focus. Typing, IME, shortcuts and
    // moving the caret must not restyle the field or the surrounding pane.
    if (e.isComposing || e.keyCode === 229) return
    if (
      e.key === 'Tab' ||
      ((e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') &&
        e.target.matches?.('button, select, [role="separator"]'))
    )
      inputMode('keyboard')
  },
  true,
)
function App() {
  const [lib, L] = useState(),
    [paper, P] = useState(),
    [Reader, setReader] = useState(null),
    [modal, M] = useState(),
    [setup, showSetup] = useState(false),
    [notice, N] = useState(''),
    [drop, D] = useState(false),
    [config, C] = useState({}),
    [q, Q] = useState(''),
    input = useRef(),
    timer = useRef(),
    prefs = useRef({}),
    firstSetup = useRef(false),
    seq = useRef(0),
    navigation = useRef(0),
    searchTerm = useRef(''),
    listed = useRef(''),
    lookup = useRef({ query: '', pin: [] }),
    locate = useRef()
  const sync = useSyncState(config)
  const [searchQueue] = useState(createSearchQueue)
  const [noteEpoch, noteCreated] = useState(0)
  useEffect(() => reconcileTranslations(config, lib?.papers), [config, lib?.papers])
  const [queue, Queue] = useState(''),
    batchId = useRef()
  const toast = (s) => {
    N(String(s?.message ?? s).replace(/^Error invoking remote method 'call': Error: /, ''))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => N(''), 5400)
  }
  const inbox = useInbox(sync,toast)
  const labels = React.useMemo(() => editionLabels(lib?.papers || []), [lib?.papers])
  const pref = lib?.prefs || {},
    lang = pref.lang || window.pv.lang || (lib?.locale?.startsWith('zh') ? 'zh' : 'en'),
    t = (a, b) => (lang === 'zh' ? a : b)
  const set = (p) => {
    Object.assign(prefs.current, p)
    L((a) => ({ ...a, prefs: { ...prefs.current } }))
    return call('setting', { key: 'prefs', value: prefs.current })
  }
  // Imports, folder changes and delayed actions can finish after a new
  // search. Refresh the live term, including from an older callback.
  async function refresh() {
    searchQueue.cancel()
    const search = searchTerm.current,
      n = ++seq.current
    try {
      const v = await call('list', { q: search })
      if (n !== seq.current) return
      listed.current = search
      L((a) => ({ ...a, ...v, listed: search, prefs: a.prefs }))
    } catch (error) {
      if (n !== seq.current) return
      searchTerm.current = listed.current
      Q(listed.current)
      toast(error)
    }
  }
  // Reading an original, a deep link or restoring a trashed paper can
  // cross a newer navigation. Keep the file operation and yield the view.
  function destination() {
    const ticket = ++navigation.current
    return () => ticket === navigation.current
  }
  async function open(p, jump, original) {
    const wanted = destination()
    if (!p) return toast(t('论文不在本书库', 'Paper not in this library'))
    if (p.deleted) {
      if (!confirm(t('从回收站恢复？', 'Restore from Trash?'))) return
      await call('patch', { id: p.id, patch: { deleted: 0 } })
      if (!wanted()) return
    }
    // Keep the desk or current paper mounted during a cold module load.
    // Attach the new reader and its navigation ticket in the same commit.
    if (!Reader) {
      try {
        const module = await loadReader()
        if (!wanted()) return
        setReader(() => module.default)
      } catch (error) {
        if (wanted()) toast(error)
        return
      }
    }
    M(null)
    showSetup(false)
    const ticket = { ...p, jump, session: uid() }
    if (original && !p.deleted) handoff(ticket, original)
    P(ticket)
  }
  async function followNoteSource(id, jump, note, active) {
    const wanted = destination()
    const doc = await call('open', { id })
    if (!wanted() || !active()) return
    if (!doc || doc.deleted) return toast(t('请先恢复来源论文。', 'Restore the source paper first.'))
    // Resolve the exact notebook again in the destination. A missing or
    // detached note must open history, never the last editor of that PDF.
    const [target] = readerTarget(doc, { kind: 'note', owner: note.owner, id: note.id })
    return open(target, jump)
  }
  async function openNote({ paper: owner, token }) {
    const wanted = destination()
    const id = await call('note.link', { paper: owner, token })
    if (!wanted()) return
    const [item, notebook] = id
      ? await Promise.all([call('open', { id: owner }), call('entries', { kind: 'note', paper: owner, id })])
      : []
    if (!wanted()) return
    if (!item || item.deleted || !notebook || notebook.owner !== owner ||
        notebook.id !== id || typeof notebook.html !== 'string' || notebook.deletedAt || notebook.archived) {
      const zh = (prefs.current.lang || lang) === 'zh'
      return toast(zh
        ? '这份便笺不可用。请核对当前书库、归档和回收站。'
        : 'This note is unavailable. Check the current library, Archive and Trash.')
    }
    // Staying in the same reader also preserves in-flight input and the
    // currently visible PDF position, including an unsaved scroll.
    if (locate.current?.({ notebook, requireOwner: owner })) {
      M(null)
      return
    }
    open(item, { notebook })
  }
  async function guide(openNow = true) {
    const wanted = openNow && destination()
    const language = prefs.current.lang || window.pv.lang || lang
    const book = await call('guide', { lang: language, initial: !openNow })
    if (book) {
      await refresh()
      if (wanted && wanted()) await open(book)
    }
  }
  async function finishSetup(openNow = false, importing = false) {
    // A missing optional resource must not block a user's own PDF or their desk.
    try {
      if (openNow || !prefs.current.introduced) await guide(openNow)
    } catch (e) {
      toast(e)
    }
    const first = firstSetup.current
    await set({ introduced: true, ...(first && { welcomePending: true }) })
    firstSetup.current = false
    showSetup(false)
    // An explicit request to read or import should lead straight to the paper.
    if (first && !openNow && !importing) M('welcome')
  }
  async function importFiles(files) {
    if (!files.length) return
    const wanted = destination()
    if (setup) await finishSetup(false, true)
    let original
    const results = [],
      errors = []
    const parser = files.length > 1 ? batchParser() : null
    if (parser) {
      batchId.current?.close()
      batchId.current = parser
    }
    const active = () => !parser || batchId.current === parser
    const folder = prefs.current.folder,
      initialSearch = seq.current
    try {
      for (const [i, f] of files.entries()) {
        if (!active()) break
        if (parser) Queue(t('导入及索引 ', 'Importing and indexing ') + (i + 1) + ' / ' + files.length)
        try {
          const staged = parser && (await parser.take())
          if (!active()) break
          const bytes =
            staged?.bytes ??
            (typeof f.arrayBuffer === 'function' ? new Uint8Array(await f.arrayBuffer()) : f.bytes)
          if (!active()) break
          const save = call('import', { name: f.name, bytes, folder, queued: !!parser })
          const quick = staged?.quick ?? parser?.parse(bytes)
          parser?.prefetch(files[i + 1], quick, active)
          const [saved, parsed] = await Promise.allSettled([save, quick])
          if (saved.status === 'rejected') throw saved.reason
          const book = saved.value
          results.push(book)
          if (!parser) original = bytes
          if (parser && active()) {
            const { indexBook } = await import('./indexer')
            const missing = await indexBook(book, active, parsed.value)
            if (missing.length) errors.push(book.title + ' · p. ' + missing.join(', '))
          }
        } catch (e) {
          errors.push(f.name + ' · ' + e.message)
        }
      }
    } finally {
      parser?.close()
      if (parser && active()) Queue('')
    }
    // A replacement batch owns its progress, final refresh and notification.
    if (parser && !active() && batchId.current) return
    if (wanted() && initialSearch === seq.current) {
      searchTerm.current = ''
      Q('')
    }
    const refreshing = refresh()
    const single = !parser && results.length === 1
    const present = single && wanted()
    if (present) await open(results[0], undefined, original)
    await refreshing
    if (parser && !active() && batchId.current) return
    if (single && !present) {
      return toast(
        results[0].duplicate
          ? t('这篇论文已在书库中。', 'This paper is already in your library.')
          : t('已加入书桌 · ', 'Added to your desk · ') + results[0].title,
      )
    }
    if (!active()) return toast(t('已停止，保留已导入的论文', 'Stopped. Imported papers were kept.'))
    if (errors.length) toast(errors.join('\n'))
    else if (results.length > 1 || results[0]?.duplicate)
      toast(
        t(
          '已处理 ' + results.length + ' 篇，重复 ' + results.filter((r) => r.duplicate).length,
          'Processed ' + results.length + ' · ' + results.filter((r) => r.duplicate).length + ' duplicates',
        ),
      )
  }
  useEffect(() => {
    const err = (e) => {
      toast(e.reason || e.error || e.message)
      e.preventDefault()
    }
    window.addEventListener('beforeunload', guardUnsaved)
    window.addEventListener('unhandledrejection', err)
    window.addEventListener('error', err)
    const stop = window.pv.watch(async (e) => {
      if (e.type === 'zoteroSync' && e.refresh) await refresh()
      if (e.type === 'open-note') await openNote(e)
      if (e.type === 'open') {
        const wanted = destination()
        const item = await call('open', { id: e.paper })
        if (!wanted()) return
        if (item && !item.deleted &&
            locate.current?.({ page: e.page, text: e.text, requireOwner: item.id })) {
          M(null)
          return
        }
        open(item, e)
      }
      if (e.type === 'import') importFiles([e])
    })
    call('init').then((a) => {
      prefs.current = { ...a.prefs }
      firstSetup.current = !a.defaultsApplied && !a.prefs?.introduced && !a.papers?.length
      if (firstSetup.current) showSetup(true)
      else if (a.deskLaunch && !a.keyRepair && !a.pendingRemovals) {
        if (a.prefs?.welcomePending) M('welcome')
        else if (a.startup?.length) M({ startup: a.startup })
      }
      L(a)
      const zh = (a.prefs?.lang || window.pv.lang || a.locale).startsWith('zh')
      if (a.keyRepair) {
        const { count, name } = a.keyRepair
        alert(
          zh
            ? '已修复 ' +
                count +
                ' 个旧记录编号。升级前的数据库副本已保存在书库目录中。请妥善保管。\n\n' +
                name
            : 'Repaired ' +
                count +
                ' legacy record IDs. Keep the pre-upgrade database copy in your library folder private.\n\n' +
                name,
        )
      }
      if (a.pendingRemovals)
        toast(
          zh
            ? '部分原件仍在等待清理。请检查书库的磁盘权限并重新启动。'
            : 'Some files need cleanup. Check library permissions and restart.',
        )
    })
    call('connect.status').then(C)
    // Load the reader and warm its bundled parser without reading a paper.
    const warm = requestIdleCallback(
      async () => {
        try {
          const [pdf] = await Promise.all([import('./Pdf'), loadReader()])
          pdf.prepareReader()
        } catch {
          /* The next real open will retry. */
        }
      },
      { timeout: 350 },
    )
    return () => {
      cancelIdleCallback(warm)
      window.removeEventListener('beforeunload', guardUnsaved)
      window.removeEventListener('unhandledrejection', err)
      window.removeEventListener('error', err)
      stop()
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dataset.theme = pref.theme || 'system'
    document.documentElement.style.fontSize = (pref.size || 15) + 'px'
  }, [lang, pref.theme, pref.size])
  function compare() {
    const selected = window.getSelection()?.toString().trim()
    if (selected && selected.length <= 180) lookup.current.query = selected
    else if (!paper && q) lookup.current.query = q.slice(0, 180)
    M('passages')
  }
  async function visit(hit, note, active) {
    const wanted = destination()
    const [doc, notebook] = await Promise.all([
      call('open', { id: hit.paper }),
      note && call('entries', { kind: 'note', paper: note.owner, id: note.id }),
    ])
    if (!wanted() || (active && !active())) return
    if (note && (!notebook || notebook.deletedAt || notebook.archived))
      throw Error(t('请先恢复对读便笺', 'Restore the comparison note first'))
    if (!doc || doc.deleted) {
      lookup.current.pin = lookup.current.pin.filter((p) => p.paper !== hit.paper)
      M(null)
      return toast(t('原文已从书库移除', 'Source removed from the library'))
    }
    M(null)
    if (notebook && locate.current &&
        (paper?.id === doc.id || notebook.linkedPapers?.includes(paper?.id))) {
      return locate.current({ notebook: { ...notebook, ownerTitle: doc.title } })
    }
    const jump = { page: hit.page, text: hit.match, block: hit.block, notebook }
    if (doc.id === paper?.id && locate.current) locate.current(jump)
    else open(doc, jump)
  }
  useEffect(() => {
    function key(e) {
      if (setup || document.querySelector('dialog[open]') || e.isComposing) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        compare()
        return
      }
      if (e.metaKey || e.ctrlKey) {
        if (e.key === 'o') {
          e.preventDefault()
          input.current.click()
        }
        if (e.key === ',') {
          e.preventDefault()
          M('general')
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [setup, paper, q])
  if (!lib) return <div className="splash">{notice || 'PaperViz'}</div>
  const settings = (tab = 'general') => M(tab),
    choose = () => input.current.click(),
    home = async () => {
      navigation.current++
      P(null)
      if (prefs.current.welcomePending) M('welcome')
      await refresh()
    }
  const theme =
    pref.theme === 'dark' || (pref.theme !== 'light' && matchMedia('(prefers-color-scheme:dark)').matches)
  const tools = (
    <>
      <Btn
        icon={Files}
        label={
          t('跨篇对读', 'Compare passages') + ' · ' + (navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl+K')
        }
        onClick={compare}
      />
      <Btn
        icon={Globe2}
        label={lang === 'zh' ? 'English' : '简体中文'}
        onClick={() => set({ lang: lang === 'zh' ? 'en' : 'zh' })}
      />
      <Btn
        icon={theme ? Sun : Moon}
        label={t('切换外观', 'Switch appearance')}
        onClick={() => set({ theme: theme ? 'light' : 'dark' })}
      />
      <Btn label={t('设置', 'Settings')} icon={Settings2} onClick={() => settings()} />
    </>
  )
  return (
    <AppContext.Provider
      value={{
        lib,
        labels,
        pref,
        lang,
        t,
        set,
        toast,
        config,
        sync,
        inbox,
        C,
        settings,
        locate,
        noteEpoch,
        noteCreated: () => noteCreated((n) => n + 1),
        openGuide: () => guide(),
        startSetup: () => {
          M(null)
          showSetup(true)
        },
        refresh,
        forgetPassages: (ids) => {
          lookup.current.pin = lookup.current.pin.filter((r) => !ids.includes(r.paper))
        },
        open,
        followNoteSource,
        choose,
        home,
        tools,
        q,
        search: (s) => {
          navigation.current++
          searchTerm.current = s
          Q(s)
          ++seq.current
          searchQueue.schedule(s, refresh)
        },
      }}
    >
      <div
        className="app"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            D(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.relatedTarget) D(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          D(false)
          if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files])
        }}
      >
        <input
          hidden
          ref={input}
          type="file"
          multiple
          accept=".pdf"
          onChange={(e) => {
            importFiles([...e.target.files])
            e.target.value = ''
          }}
        />
        <div style={{ display: 'contents' }} inert={setup || undefined} aria-hidden={setup || undefined}>
          <ReaderStage paper={paper} Reader={Reader}>
            <Desk />
          </ReaderStage>
        </div>
        {setup && (
          <Setup resume={!!paper} finish={(intent) => finishSetup(false, intent === 'import')} readGuide={() => finishSetup(true)} />
        )}
        {queue && (
          <div className="queue">
            <small>{queue}</small>
            <Btn
              onClick={() => {
                batchId.current?.close()
                batchId.current = null
                Queue('')
              }}
            >
              {t('停止', 'Stop')}
            </Btn>
          </div>
        )}
        {drop && (
          <div className="drop">
            <div className="weight">
              <Upload />
              {t('松开收入书库', 'Release to add to library')}
            </div>
          </div>
        )}
        {modal === 'welcome' ? (
          <FirstWelcome close={() => M(null)} />
        ) : modal === 'inbox' || modal?.startup ? (
          <Inbox close={() => M(null)} startup={modal.startup} />
        ) : modal === 'passages' ? (
          <Passages state={lookup} visit={visit} close={() => {
            destination()
            M(null)
          }} />
        ) : (
          modal && <Settings initial={modal} close={() => M(null)} />
        )}
        {notice && (
          <div role="status" className="toast" onClick={() => N('')}>
            {notice}
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
