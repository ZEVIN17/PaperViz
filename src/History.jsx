import React, { useState, useLayoutEffect, useEffect, useMemo, useRef } from 'react'
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  ChevronLeft,
  Check,
  Copy,
  MoreHorizontal,
  Plus,
  Pin,
  PinOff,
  Search,
  Star,
  Trash2,
  Undo2,
  X,
  GitBranch,
  BookOpen,
} from 'lucide-react'
import { Btn, Modal, Picker, call, useApp } from './ui'
import { useReading } from './reading-context'
import {
  entryText,
  chatLocation,
  readerTarget,
  snippet,
  isActive,
  keyFor,
  text,
  sessionTitle,
  resumeKind,
  latestPreview,
} from './entries'
import { recoverChats } from './chat-recovery'
import { recoveryContent } from './emergency-export'
import { usePaperMirror, mirrorLabel } from './usePaperMirror'
import { createSearchQueue } from './search-queue'
import './history.css'

const cached = new WeakMap()
function bodyOf(row) {
  if (!cached.has(row)) cached.set(row, entryText(row))
  return cached.get(row)
}
const resume = (row) => (row.remote ? row.resume : resumeKind(row))
function dateOf(stamp, lang, full = false) {
  const date = new Date(stamp)
  if (!stamp || !Number.isFinite(date.valueOf())) return ''
  return date.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en', {
    year: full || date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    month: 'short',
    day: 'numeric',
    hour: full ? '2-digit' : undefined,
    minute: full ? '2-digit' : undefined,
  })
}
export function HistoryButton({ kind, book, disabled }) {
  const [review, show] = useState(false)
  const { t, toast } = useApp(),
    n = kind === 'note',
    r = book.current
  async function exportDraft({ row }) {
    try {
      const success = await call('export', {
        name: 'PaperViz-' + kind + '.json',
        text: recoveryContent([{ kind, row }]),
      })
      if (success) toast(t('已导出恢复文件', 'Recovery file exported'))
    } catch (e) {
      toast(e)
    }
  }
  const title = n ? t('便笺列表', 'All notes') : t('会话', 'Sessions')
  return (
    <>
      <Btn
        icon={ChevronLeft}
        className="history-toggle"
        disabled={disabled}
        label={title}
        onClick={() => book.browse(true)}
      >
        <span>{n ? t('全部便笺', 'All notes') : text(r.title) || t('历史会话', 'History')}</span>
      </Btn>
      {!!book.failed.length && (
        <Btn data-save="failed" onClick={() => show(true)}>
          {book.failed.some((d) => d.volatile) ? t('仅在内存中', 'In memory only') : t('未保存', 'Unsaved')}{' '}
          · {book.failed.length}
        </Btn>
      )}
      {review && book.failed.length > 0 && (
        <Modal title={t('恢复未保存的修改', 'Recover unsaved changes')} close={() => show(false)}>
          <div className="history-details">
            <p>
              {t(
                '书库写入失败。恢复时会单独保存，不会覆盖原记录。',
                'The library write failed. Save a separate copy to keep the original intact.',
              )}
            </p>
            {book.failed.map((item) => (
              <section key={keyFor(item.row)}>
                <strong>{text(item.row.title) || t('无标题', 'Untitled')}</strong>
                <p>{snippet(entryText(item.row), '')}</p>
                {item.volatile ? (
                  <p role="alert" className="warn">
                    {t(
                      '设备存储空间不足，请保留窗口并先复制内容。',
                      'Temporary copy in memory only. Keep this window open and copy your work.',
                    )}
                  </p>
                ) : (
                  <small>
                    {t('暂存在此设备，恢复后清除。', 'Temporarily held on this device until saved.')}
                  </small>
                )}
                <div className="row">
                  <Btn
                    className="primary"
                    onClick={() =>
                      book.retry(item).then((ok) => {
                        if (ok) show(false)
                      })
                    }
                  >
                    {t('另存恢复副本', 'Save recovery copy')}
                  </Btn>
                  <Btn onClick={() => exportDraft(item)}>{t('导出 JSON', 'Export JSON')}</Btn>
                </div>
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
function NoteMirror({ owner, current, mirror }) {
  const { config, t } = useApp()
  const other = usePaperMirror(owner !== current ? owner : null)
  if (!config.mirror) return null
  const value = owner === current ? mirror : other
  return (
    <small className="history-mirror" role="status" data-sync={value?.state}>
      {t('所属论文的 Markdown', 'Paper Markdown')} ·{' '}
      {mirrorLabel(value, t) || t('暂无同步记录', 'No sync record yet')}
    </small>
  )
}

export function History({ kind, book, visible, disabled = false, mirror }) {
  const { t, lang, open, toast, noteEpoch } = useApp(),
    { paper } = useReading(),
    n = kind === 'note'
  const { current, rows, choose, organize, browse, create } = book
  const [scope, scopeTo] = useState('paper'),
    [view, setView] = useState('recent'),
    [query, Q] = useState('')
  const [remote, setRemote] = useState(null),
    [loading, busy] = useState(false),
    [edit, E] = useState()
  const [limit, more] = useState(40),
    [topic, setTopic] = useState(''),
    [time, period] = useState('all')
  const search = useRef(),
    request = useRef(0),
    list = useRef()
  const [searchQueue] = useState(createSearchQueue)
  const q = query.trim()
  const localOnly = !book.partial && scope === 'paper' && !n
  // A saved comparison can arrive outside this reader's note editor.
  const changes = n && noteEpoch
  const newLabel = n ? t('新便笺', 'New note') : t('新对话', 'New chat')
  const back = n ? t('返回编辑', 'Back to editor') : t('返回对话', 'Back to chat')
  const unnamed = n ? t('阅读便笺', 'Reading notes') : t('新对话', 'New chat')
  useLayoutEffect(() => {
    if (!visible) return
    const ref = search.current
    ref.focus({ preventScroll: true })
    const key = (e) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'f')) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key !== 'Escape') ref.select()
        else if (query) Q('')
        else browse(false)
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [visible, query])
  useEffect(() => {
    if (!visible || localOnly) {
      setRemote(null)
      busy(false)
      return
    }
    let live = true
    busy(true)
    setRemote(null)
    searchQueue.schedule(q, async () => {
      try {
        const data = await call('history', {
          kind,
          paper: paper.id,
          q,
          scope,
          includeHome: book.partial || !!changes,
        })
        if (live) setRemote({ scope, q, rows, data })
      } catch (e) {
        if (live) toast(e)
      } finally {
        if (live) busy(false)
      }
    })
    return () => {
      live = false
      searchQueue.cancel()
    }
  }, [visible, scope, q, rows, localOnly, book.partial, changes])
  useLayoutEffect(() => {
    request.current++
    more(40)
    if (list.current) list.current.scrollTop = 0
  }, [q, view, scope, topic, time])
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  // A previously opened note may belong to another collection or have been
  // removed since the visit. The current library query owns all foreign rows.
  const visibleRows = useMemo(() => {
    const local = rows.filter((row) => row.owner === paper.id)
    if (
      loading ||
      localOnly ||
      !visible ||
      remote?.scope !== scope ||
      remote.q !== q ||
      remote.rows !== rows
    )
      return local
    // A local editor can be ahead of the SQL copy by one IPC acknowledgement.
    const loaded = new Set(local.map((r) => r.id))
    for (const r of local) if (r.recoveredFrom) loaded.add(r.recoveredFrom)
    return [...local, ...remote.data.filter((r) => r.owner !== paper.id || !loaded.has(r.id))]
  }, [rows, paper.id, loading, localOnly, remote, scope, q, visible])
  const matches = useMemo(() => {
    if (!visible) return []
    const needle = q.toLocaleLowerCase()
    const since = time === 'all' ? 0 : Date.now() - Number(time) * 86400000
    return visibleRows
      .filter((r) => {
        if (since && !(r.updatedAt >= since)) return false
        if (view === 'trash' ? !r.deletedAt : r.deletedAt) return false
        if (view === 'archive' && !r.archived) return false
        if (view === 'recent' && r.archived && !needle) return false
        if (view === 'favorite' && !r.favorite) return false
        if (view === 'pinned' && !r.pinned) return false
        if (view === 'continue' && (!resume(r) || r.archived)) return false
        if (topic && r.topic !== topic) return false
        return (
          r.remote ||
          !needle ||
          [r.title, r.topic, r.ownerTitle || paper.title, bodyOf(r)].some((s) =>
            text(s).toLocaleLowerCase().includes(needle),
          )
        )
      })
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0))
  }, [visible, visibleRows, view, q, topic, time, paper.title])
  async function resolve(row) {
    if (!row.remote) return book.find(row)
    const r = await call('entries', { paper: row.owner, kind, id: row.id })
    if (!r) throw Error(t('来源已移动，请重新打开列表。', 'Source moved. Reopen history.'))
    if (n && typeof r.html !== 'string')
      throw Error(t('便笺无法读取，原记录已保留。', 'Unreadable note. The original was preserved.'))
    if (!n && r.owner === paper.id) {
      const [safe] = recoverChats([r]).entries
      if (!safe)
        throw Error(t('会话无法读取，原记录已保留。', 'Unreadable chat. The original was preserved.'))
      return safe
    }
    return { ...r, ownerTitle: row.ownerTitle }
  }
  async function visit(r, actions = false) {
    if (disabled) return
    const seq = ++request.current
    try {
      const row = await resolve(r)
      if (request.current !== seq) return
      if (row.owner !== paper.id) {
        const doc = await call('open', { id: row.owner })
        if (request.current !== seq) return
        if (!doc || doc.deleted) throw Error(t('来源论文已移除', 'Source paper was removed'))
        if (
          scope === 'project' &&
          (!paper.metadata.folder || doc.metadata?.folder !== paper.metadata.folder)
        )
          throw Error(t('课题夹已变更，请刷新列表。', 'Collection changed. Reopen the list.'))
        row.ownerTitle = doc.title
        if (actions || !isActive(row)) return E(row)
        if (!n) return open(...readerTarget(doc, { kind, id: row.id, ...chatLocation(row) }))
        if (typeof row.html !== 'string')
          throw Error(t('便笺无法读取，原记录已保留。', 'Unreadable note. The original was preserved.'))
      } else if (actions || !isActive(row)) return E(row)
      choose(row)
    } catch (e) {
      toast(e)
    }
  }
  function change(part) {
    const r = edit
    E(null)
    organize(r, part)
  }
  function duplicate() {
    const { title, topic, html } = edit
    const copy = { ...book.blank(), title: (text(title) || unnamed) + t(' · 副本', ' · Copy'), topic, html }
    E(null)
    create(copy)
  }
  const topics = [
    ...new Set(
      visibleRows
        .filter((r) => !r.deletedAt)
        .map((r) => text(r.topic))
        .filter(Boolean),
    ),
  ]
  const items = matches.slice(0, limit)
  return (
    <div
      className="history-view"
      aria-label={n ? t('便笺管理', 'Notes library') : t('会话管理', 'Chat history')}
    >
      <div className="history-top">
        <Btn
          label={back}
          icon={ArrowLeft}
          onClick={() => {
            request.current++
            browse(false)
          }}
        />
        <h2>{n ? t('我的便笺', 'My notes') : t('历史会话', 'Chat history')}</h2>
        <Btn icon={Plus} className="primary" disabled={disabled} onClick={() => create()}>
          {newLabel}
        </Btn>
      </div>
      <div className="history-query">
        <Search size={17} />
        <input
          aria-label={t('搜索历史', 'Search history')}
          ref={search}
          maxLength={300}
          value={query}
          onChange={(e) => Q(e.target.value)}
          placeholder={
            n
              ? t('搜索标题、正文或课题', 'Search notes or topics')
              : t('搜索问题、回答或课题', 'Search questions, answers or topics')
          }
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && e.key === 'Enter' && items[0]) visit(items[0])
          }}
        />
        {query && <Btn icon={X} label={t('清除搜索', 'Clear search')} onClick={() => Q('')} />}
      </div>
      <div className="history-filters">
        <Picker
          label={t('论文范围', 'Papers')}
          options={{
            paper: t('当前论文', 'This paper'),
            ...(paper.metadata.folder ? { project: t('同一课题夹', 'Same collection') } : {}),
            library: t('整个书库', 'Library'),
          }}
          value={scope}
          onChange={(v) => {
            setRemote(null)
            scopeTo(v)
            setTopic('')
          }}
        />
        <Picker
          label={t('分类', 'Category')}
          options={{
            recent: t('最近编辑', 'Recent'),
            ...(!n && { continue: t('待继续', 'To continue') }),
            pinned: t('置顶', 'Pinned'),
            favorite: t('收藏', 'Favorites'),
            archive: t('已归档', 'Archived'),
            trash: t('已删除', 'Trash'),
          }}
          value={view}
          onChange={setView}
        />
        <Picker
          label={t('编辑时间', 'Edited')}
          value={time}
          onChange={period}
          options={{
            all: t('全部时间', 'Any time'),
            1: t('近 24 小时', 'Last day'),
            7: t('近一周', 'Last week'),
            30: t('近一月', 'Last month'),
          }}
        />
        {!!(topics.length || topic) && (
          <Picker
            label={t('课题', 'Topic')}
            value={topic}
            onChange={setTopic}
            options={Object.fromEntries([['', t('所有课题', 'All topics')], ...topics.map((x) => [x, x])])}
          />
        )}
      </div>
      <div ref={list} className="history-list scroll" aria-busy={loading}>
        {items.map((r) => {
          const title =
            (r.recovered || r.conflictOf ? t('已恢复 · ', 'Recovered · ') : '') +
            (text(r.title) || (!n && sessionTitle(r.draft)) || unnamed)
          const progress = n ? '' : resume(r)
          const unsent = progress === 'unsent' && !q
          const preview =
            unsent && (!r.title || r.owner !== paper.id)
              ? r.owner === paper.id
                ? t('草稿 · 尚未发送', 'Draft · Not sent')
                : t('打开所属论文查看草稿', 'Open its paper to read the draft')
              : r.remote
                ? r.preview
                : n || q
                  ? snippet(bodyOf(r), q)
                  : latestPreview(r, true)
          return (
            <div
              className="history-row"
              key={keyFor(r)}
              data-record={r.id}
              data-current={keyFor(r) === keyFor(current)}
              onContextMenu={(e) => {
                e.preventDefault()
                visit(r, true)
              }}
            >
              <button className="history-open" disabled={disabled} onClick={() => visit(r)}>
                <strong>
                  {r.pinned && <Pin size={13} />} {r.favorite && <Star size={13} />}{' '}
                  {r.branch && <GitBranch size={14} />} <span>{title}</span>
                </strong>
                <span>{preview || t('暂无内容', 'Empty')}</span>
                <small>
                  {r.owner !== paper.id && <BookOpen size={12} />}
                  {[
                    r.archived ? t('已归档', 'Archived') : null,
                    progress === 'incomplete'
                      ? t('回答未完成', 'Incomplete reply')
                      : progress && (!unsent || r.title || r.owner !== paper.id)
                        ? t('草稿', 'Draft')
                        : null,
                    text(r.topic),
                    r.owner !== paper.id && text(r.ownerTitle),
                    dateOf(r.updatedAt, lang),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
              <Btn
                icon={MoreHorizontal}
                label={t('管理', 'Manage') + ' · ' + title}
                disabled={disabled}
                onClick={() => visit(r, true)}
              />
            </div>
          )
        })}
        {!items.length && !loading && (
          <p className="history-empty">
            {q
              ? t('没有匹配项。可试试整个书库。', 'No matches. Try the full library.')
              : t('此处暂无记录', 'No entries here yet')}
          </p>
        )}
        {limit < matches.length && (
          <Btn onClick={() => more((c) => c + 40)}>{t('显示更多', 'Show more')}</Btn>
        )}
      </div>
      {edit && (
        <Modal title={text(edit.title) || unnamed} close={() => E(null)}>
          <div className="history-details">
            <small>
              {[
                edit.createdAt && t('创建 ', 'Created ') + dateOf(edit.createdAt, lang, true),
                edit.updatedAt && t('更新 ', 'Edited ') + dateOf(edit.updatedAt, lang, true),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <p>{edit.ownerTitle || paper.title}</p>
            {n && !edit.deletedAt && (
              <NoteMirror owner={edit.owner} current={current.owner} mirror={mirror} />
            )}
            {edit.deletedAt ? (
              <Btn
                icon={Undo2}
                className="primary"
                onClick={() => change({ deletedAt: null, archived: false })}
              >
                {t('恢复', 'Restore')}
              </Btn>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const f = new FormData(e.currentTarget)
                    change({ title: f.get('title').trim(), topic: f.get('topic').trim() })
                  }}
                >
                  <label className="field">
                    {t('重命名', 'Rename')}
                    <input
                      name="title"
                      defaultValue={text(edit.title)}
                      placeholder={unnamed}
                      maxLength={240}
                    />
                  </label>
                  <label className="field">
                    {t('移至课题', 'Move to topic')}
                    <input
                      name="topic"
                      list="history-topics"
                      defaultValue={text(edit.topic)}
                      placeholder={t('输入新课题，或留空移出', 'New topic or blank to remove')}
                      maxLength={80}
                    />
                  </label>
                  <datalist id="history-topics">
                    {topics.map((v) => (
                      <option value={v} key={v} />
                    ))}
                  </datalist>
                  <Btn type="submit" icon={Check} className="primary">
                    {t('保存', 'Save')}
                  </Btn>
                </form>
                <div className="row wrap">
                  <Btn icon={edit.pinned ? PinOff : Pin} onClick={() => change({ pinned: !edit.pinned })}>
                    {edit.pinned ? t('取消置顶', 'Unpin') : t('置顶', 'Pin')}
                  </Btn>
                  <Btn icon={Star} onClick={() => change({ favorite: !edit.favorite })}>
                    {edit.favorite ? t('取消收藏', 'Unfavorite') : t('收藏', 'Favorite')}
                  </Btn>
                  {n && (
                    <Btn icon={Copy} onClick={duplicate}>
                      {edit.owner === paper.id
                        ? t('复制便笺', 'Duplicate note')
                        : t('复制到本篇', 'Copy to this paper')}
                    </Btn>
                  )}
                  <Btn
                    icon={edit.archived ? ArchiveRestore : Archive}
                    onClick={() => change({ archived: !edit.archived })}
                  >
                    {edit.archived ? t('取消归档', 'Unarchive') : t('归档', 'Archive')}
                  </Btn>
                  <Btn icon={Trash2} onClick={() => change({ deletedAt: Date.now() })}>
                    {t('移至回收站', 'Move to Trash')}
                  </Btn>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
