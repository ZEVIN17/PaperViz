import { Envelope } from './Inbox'
import { syncLabel, needsAttention } from './sync-state'
import React, { useState, useRef } from 'react'
import {
  Search,
  Upload,
  Trash2,
  MoreHorizontal,
  Plus,
  FolderPlus,
  LayoutGrid,
  List,
  BookOpen,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Check,
  CheckSquare,
  FolderOpen,
  NotebookPen,
  BookMarked,
  History,
} from 'lucide-react'
import { Btn, Modal, Field, Picker, paint, useApp, call, uid } from './ui'
import PurgeReview from './PurgeReview'
import { shelf } from './shelf'
import { Bookshelf } from './Bookshelf'
import { Revisit } from './Revisit'
import { AddToCollection } from './AddToCollection'
import DeskNotes from './DeskNotes'

const StableShelf = React.memo(Bookshelf)

const Collections = React.memo(function Collections({ folders, counts, actions, one, many, label }) {
  return folders.map((a) => {
    const n = counts.get(a.id) || 0
    return (
      <div className="folder" key={a.id} style={{ '--cloth': a.color }}>
        <button onClick={() => actions.folder(a.id)}>
          <b>{a.name}</b>
          <small>
            {n} &nbsp; {n === 1 ? one : many}
          </small>
        </button>
        <Btn icon={MoreHorizontal} label={label} onClick={() => actions.editFolder(a)} />
      </div>
    )
  })
})

function CollectionPaging({ strip, count }) {
  const { t } = useApp()
  const [edges, setEdges] = useState(0)
  React.useEffect(() => {
    const el = strip.current
    const update = () => {
      const rest = el.scrollWidth - el.clientWidth - el.scrollLeft
      setEdges((el.scrollLeft > 1 ? 1 : 0) | (rest > 1 ? 2 : 0))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [strip, count])
  if (!edges) return null
  function advance(direction) {
    const el = strip.current
    if (el.children.length < 2) return
    const first = el.children[0].getBoundingClientRect()
    const step = el.children[1].getBoundingClientRect().left - first.left
    const padding = parseFloat(getComputedStyle(el).paddingInlineStart)
    const visible = 1 + Math.floor((el.clientWidth - 2 * padding - first.width + 1) / step)
    el.scrollBy({ left: direction * step * Math.max(1, visible) })
  }
  return (
    <div className="row collection-paging">
      <Btn
        icon={ChevronLeft}
        label={t('上一组课题', 'Previous collections')}
        disabled={!(edges & 1)}
        onClick={() => advance(-1)}
      />
      <Btn
        icon={ChevronRight}
        label={t('下一组课题', 'Next collections')}
        disabled={!(edges & 2)}
        onClick={() => advance(1)}
      />
    </div>
  )
}

function SyncBadge() {
  const { sync, t } = useApp()
  const state = sync.zotero
  if (!state) return null
  const title = syncLabel(state, t)
  return (
    <span aria-label={title} title={title}>
      {state === 'synced'
        ? ' ✓'
        : state === 'syncing'
          ? ' …'
          : state === 'paused'
            ? ' · ' + title
            : state === 'pending'
              ? ' ◷'
              : needsAttention(state)
                ? ' · !'
                : ' · ' + title}
    </span>
  )
}

export default function Desk() {
  const {
    labels,
    config,
    sync,
    lib: { folders, papers, listed = '' },
    toast,
    t,
    pref,
    set,
    open,
    openGuide,
    choose,
    refresh,
    forgetPassages,
    settings,
    tools,
    q,
    search,
  } = useApp()
  const [notes, find] = useState(false)
  const [recap, revisit] = useState(null)
  const shelfPosition = useRef()
  const strip = useRef(null)
  const [adding, Add] = useState(false)
  const [citationOpen, showCitation] = useState(false)
  const [removing, reviewRemoval] = useState(null)
  const [edit, E] = useState(),
    [batch, B] = useState(false),
    [selected, S] = useState([]),
    scroll = useRef()
  const {
    folder: f,
    byId,
    counts,
    trash,
    visible,
    latest,
  } = React.useMemo(
    () => shelf(papers, folders, pref.folder, pref.filter),
    [papers, folders, pref.folder, pref.filter],
  )
  React.useEffect(() => showCitation(false), [edit?.id])
  const original = edit?.id && edit.name == null && papers.find((p) => p.id === edit.id)
  const reviewed = original && !original.deleted && !!original.metadata.page
  const unchanged =
    reviewed &&
    original.title === edit.title &&
    original.author === edit.author &&
    original.subtitle === edit.subtitle &&
    original.metadata.folder === edit.metadata.folder &&
    original.metadata.bibliography === edit.metadata.bibliography
  const chosen = React.useMemo(() => new Set(selected), [selected])
  const pending = q !== listed
  const searchable = !trash && !batch && !!q.trim()
  React.useLayoutEffect(() => find(false), [q, pref.filter, f?.id, batch])
  const acting = useRef(false)
  React.useLayoutEffect(() => {
    S((prior) => (prior.length ? [] : prior))
    reviewRemoval(null)
  }, [q])
  function filter(filter, folder = null) {
    set({ filter, folder, offset: 0, shelfAnchor: null })
    S([])
    B(false)
    scroll.current.scrollTop = 0
  }
  const save = async () => {
    if (edit.name != null) {
      await call('setting', { key: 'folders', value: [...folders.filter((f) => f.id !== edit.id), edit] })
    } else {
      const { id, title, author, subtitle, metadata } = edit
      await call('patch', {
        id,
        patch: {
          title,
          author,
          subtitle,
          metadata: {
            folder: metadata.folder,
            manual: true,
            ...(metadata.bibliography && { bibliography: metadata.bibliography }),
          },
        },
      })
    }
    E(null)
    refresh()
  }
  async function action(ids, kind, folder, choice, copies) {
    if (pending || !ids.length || acting.current) return
    if (batch) {
      const shown = new Set(visible.map((r) => r.id))
      if (ids.some((id) => !shown.has(id))) {
        S([])
        return toast(t('列表已变动，请重新选择。', 'The list changed. Select papers again.'))
      }
    }
    if (kind === 'purge' && !choice) {
      if (removing) return
      E(null)
      reviewRemoval(ids)
      return
    }
    acting.current = true
    try {
      if (kind === 'purge' && !copies.matches())
        throw Error(t('未保存的内容已变动，请重新核对。', 'Unsaved changes arrived. Review again.'))
      const result =
        kind === 'purge'
          ? await call('purge', { ids, choice })
          : await call('organize', { ids, action: kind, folder, zh: t(true, false) })
      if (result?.cancelled) return
      if (kind === 'trash' || kind === 'purge') forgetPassages(ids)
      E(null)
      B(false)
      S([])
      if (kind === 'purge') {
        if (!copies.clear())
          toast(t('已删除论文。新到的恢复副本已保留。', 'Papers deleted. New recovery copies were kept.'))
        else if (result?.deferred)
          toast(
            t(
              '已从书库移除。部分原件被占用，重启后会重试清理。',
              'Removed from the library. Cleanup of busy files will retry on restart.',
            ),
          )
      }
    } catch (e) {
      toast(e)
    } finally {
      acting.current = false
      await refresh()
    }
  }
  // A search draft can change every frame. Keep the already rendered
  // results stable until their data or their pending state actually changes.
  // Clicks always run the latest committed navigation callbacks.
  const current = useRef()
  React.useLayoutEffect(() => {
    current.current = { filter, open, set }
  })
  const actions = React.useMemo(
    () => ({
      folder: (id) => current.current.filter('all', id),
      editFolder: (a) => E({ ...a }),
      select: (id) => S((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
      edit: (a, position) => {
        shelfPosition.current = position
        E(a)
      },
      recap: (book, position) => revisit({ book, position }),
      open: (a, position) => {
        current.current.set(position)
        current.current.open(a)
      },
    }),
    [],
  )
  const picker = (v, fn) => (
    <Picker
      disabled={pending}
      label={t('归入课题', 'Move to collection')}
      value={v}
      onChange={fn}
      options={{
        ...(v === '-' ? { '-': t('归入课题', 'Move to…') } : {}),
        '': t('未归档', 'Unfiled'),
        ...Object.fromEntries(folders.map((a) => [a.id, a.name])),
      }}
    />
  )
  return (
    <>
      <header className="top">
        <div className="brand">
          <img src="mark.svg" alt="" />
          PaperViz
        </div>
        <label className="search">
          <Search size={17} />
          <input
            type="search"
            placeholder={t('搜索论文、作者或便笺', 'Search papers, authors or notes')}
            value={q}
            onFocus={() => call('search.prepare').catch(() => {})}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (searchable && e.altKey && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                find(true)
              }
            }}
          />
        </label>
        <div className="row">
          <Envelope />
          {tools}
        </div>
      </header>
      <main className="desk scroll" ref={scroll}>
        <div className="shelf">
          <div className="row spread">
            <div>
              <div className="eyebrow" role="status">
                {t('私人藏书', 'PERSONAL LIBRARY')} &nbsp; / &nbsp;{' '}
                {pending ? t('检索中…', 'Searching…') : String(visible.length).padStart(2, '0')}
              </div>
              <h1>{trash ? t('回收站', 'Trash') : f?.name || t('我的书桌', 'My desk')}</h1>
            </div>
            <div className="row">
              {(f || trash) && (
                <Btn icon={ArrowLeft} onClick={() => filter('all')}>
                  {t('书桌', 'My desk')}
                </Btn>
              )}
              {f && (
                <Btn
                  icon={Plus}
                  onClick={() => {
                    S([])
                    Add(true)
                  }}
                >
                  {t('从集合添加', 'Add existing')}
                </Btn>
              )}
              {f && (
                <Btn
                  onClick={() => E({ ...f })}
                  icon={MoreHorizontal}
                  label={t('编辑课题', 'Edit collection')}
                />
              )}
              {!trash && (
                <>
                  <Btn
                    className="secondary"
                    label="Zotero"
                    title={syncLabel(sync.zotero, t) || 'Zotero'}
                    onClick={() => settings('zotero')}
                  >
                    Zotero{config?.collection && <SyncBadge key={config.collection.key} />}
                  </Btn>
                  <Btn className="primary" icon={Upload} onClick={choose}>
                    {t('导入论文', 'Import PDF')}
                  </Btn>
                </>
              )}
            </div>
          </div>
          {!trash && !f && (
            <>
              <div className="sectionTitle">
                <h2>{t('课题档案', 'Collections')}</h2>
                <CollectionPaging strip={strip} count={folders.length} />
                <Btn
                  icon={FolderPlus}
                  onClick={() => E({ name: '', id: uid(), color: paint[folders.length % paint.length] })}
                >
                  {t('新建课题', 'New collection')}
                </Btn>
              </div>
              <div className="collection-row">
                <div ref={strip} className="folders" role="group" aria-label={t('课题档案', 'Collections')}>
                  <Collections
                    folders={folders}
                    counts={counts}
                    actions={actions}
                    one={t('篇', 'paper')}
                    many={t('篇', 'papers')}
                    label={t('编辑课题', 'Edit collection')}
                  />
                  {!folders.length && (
                    <button
                      className="ghostFolder"
                      onClick={() => E({ name: '', id: uid(), color: paint[0] })}
                    >
                      <Plus />
                      {t('给研究方向建一个档案夹', 'Start a research collection')}
                    </button>
                  )}
                </div>
                {latest && !trash && (
                  <div className="resume-box">
                    <button
                      className="resume"
                      disabled={pending}
                      title={
                        latest.metadata.anchor?.page === latest.metadata.page
                          ? latest.metadata.anchor.text
                          : undefined
                      }
                      onClick={() => open(latest)}
                    >
                      <BookMarked />
                      <span>
                        <small>
                          {t('继续阅读', 'Pick up where you left off')} · p. {latest.metadata.page}
                        </small>
                        <b>{labels.heading(latest)}</b>
                      </span>
                      <ChevronRight />
                    </button>
                    <button
                      className="recap-launch"
                      disabled={pending}
                      onClick={() => revisit({ book: latest })}
                    >
                      <History size={18} />
                      {t('研究回顾', 'Recap')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          {!papers.length && !q && !trash ? (
            <div className="welcome">
              <div className="folio">
                <div>
                  01
                  <br />
                  <i>PaperViz</i>
                </div>
                <div>
                  Fig. 1<br />
                  <span>∿</span>
                </div>
              </div>
              <div>
                <h2>{t('从一篇论文开始', 'Start with a paper')}</h2>
                <p>
                  {t(
                    '拖入 PDF 即可阅读。原件和便笺保存在这台设备上。',
                    'Drop a PDF here. Your papers and notes stay on this device.',
                  )}
                </p>
                <div className="row">
                  <Btn className="primary" icon={FolderOpen} onClick={choose}>
                    {t('选择文件', 'Choose files')}
                  </Btn>
                  <Btn icon={BookOpen} onClick={openGuide}>
                    {t('打开用户指南', 'Open user guide')}
                  </Btn>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="sectionTitle">
                <h2>{t('论文集合', 'Papers')}</h2>
                {!f && (
                  <div className="rail">
                    {Object.entries({
                      all: t('全部', 'All'),
                      loose: t('未归档', 'Unfiled'),
                      trash: t('回收站', 'Trash'),
                    }).map(([k, l]) => (
                      <Btn active={(pref.filter || 'all') === k} key={k} onClick={() => filter(k)}>
                        {l}
                      </Btn>
                    ))}
                  </div>
                )}
                <span className="grow" />
                {searchable && (
                  <Btn
                    icon={NotebookPen}
                    disabled={pending}
                    title={t('查找便笺 · Alt + Enter', 'Find notes · Alt + Enter')}
                    aria-keyshortcuts="Alt+Enter"
                    onClick={() => find(true)}
                  >
                    {t('查找便笺', 'Find notes')}
                  </Btn>
                )}
                <Btn
                  label={t('切换列表', 'Toggle list')}
                  icon={pref.list ? LayoutGrid : List}
                  onClick={() => set({ list: !pref.list })}
                />
                <Btn
                  icon={CheckSquare}
                  onClick={() => {
                    B(!batch)
                    S([])
                  }}
                >
                  {batch ? t('完成', 'Done') : t('批量管理', 'Select')}
                </Btn>
              </div>
              {trash && (
                <p>
                  {t(
                    '保留至你手动永久删除，外部 PDF 不受影响。',
                    'Items remain until you permanently delete them. External PDFs stay untouched.',
                  )}
                </p>
              )}
              {batch && (
                <div className="row batch">
                  <Btn disabled={pending} onClick={() => S(visible.map((p) => p.id))}>
                    {t('全选', 'All')} · {selected.length}
                  </Btn>
                  {!trash && picker('-', (v) => v !== '-' && action(selected, 'move', v))}
                  {f && (
                    <Btn
                      disabled={pending || !selected.length}
                      onClick={() => action(selected, 'move', null)}
                    >
                      {t('移出', 'Remove')}
                    </Btn>
                  )}
                  {trash && (
                    <Btn disabled={pending || !selected.length} onClick={() => action(selected, 'restore')}>
                      {t('恢复', 'Restore')}
                    </Btn>
                  )}
                  <Btn
                    className="danger"
                    disabled={pending || !selected.length}
                    onClick={() => action(selected, trash ? 'purge' : 'trash')}
                  >
                    {trash ? t('永久删除', 'Delete permanently') : t('移到回收站', 'Move to Trash')}
                  </Btn>
                </div>
              )}
              {!pending && !visible.length && <p>{t('这里还没有论文。', 'No papers here.')}</p>}
              <StableShelf
                labels={labels}
                pending={pending}
                visible={visible}
                byId={byId}
                chosen={chosen}
                batch={batch}
                select={actions.select}
                edit={actions.edit}
                recap={actions.recap}
                open={actions.open}
                scroll={scroll}
                list={!!pref.list}
                unread={t('未读', 'Unread')}
                manage={t('管理论文', 'Manage paper')}
                resume={pref}
              />
            </>
          )}
          <footer>
            {(papers.length > 0 || trash || q) && (
              <Btn icon={BookOpen} onClick={openGuide}>
                {t('打开用户指南', 'Open user guide')}
              </Btn>
            )}
            <Btn onClick={() => settings('help')}>{t('帮助与反馈', 'Help & feedback')}</Btn>
            <span className="grow" />
            <Btn icon={Trash2} onClick={() => filter('trash')}>
              {t('回收站', 'Trash')}
            </Btn>
          </footer>
        </div>
      </main>
      {removing && (
        <PurgeReview
          ids={removing}
          close={() => reviewRemoval(null)}
          commit={(choice, copies) => {
            reviewRemoval(null)
            action(removing, 'purge', undefined, choice, copies)
          }}
        />
      )}
      {adding && f && <AddToCollection folder={f} byId={byId} close={() => Add(false)} />}
      {edit && (
        <Modal
          title={edit.name != null ? t('课题档案', 'Collection') : t('论文信息', 'Paper details')}
          close={() => E(null)}
        >
          {edit.name != null ? (
            <>
              <Field
                autoFocus
                title={t('课题名称', 'Collection name')}
                value={edit.name}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && edit.name.trim()) {
                    e.preventDefault()
                    save()
                  }
                }}
                onChange={(name) => E({ ...edit, name })}
              />
              <div className="row">
                {paint.map((c, index) => (
                  <button
                    key={c}
                    className="swatch"
                    aria-pressed={edit.color === c}
                    aria-label={t(
                      ['酒红', '陶橙', '蓝灰', '湖蓝', '墨绿', '橄榄', '梅紫', '咖啡'][index],
                      ['Burgundy', 'Terracotta', 'Slate', 'Lake blue', 'Forest', 'Olive', 'Plum', 'Coffee'][
                        index
                      ],
                    )}
                    title={c}
                    style={{ background: c }}
                    onClick={() => E({ ...edit, color: c })}
                  >
                    {edit.color === c && <Check size={16} />}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {reviewed && (
                <Btn
                  icon={History}
                  disabled={!unchanged}
                  title={unchanged ? undefined : t('请先保存修改', 'Save changes first')}
                  onClick={() => revisit({ book: original, position: shelfPosition.current })}
                >
                  {t('研究回顾', 'Research recap')}
                </Btn>
              )}
              {['title', 'author', 'subtitle'].map((k, i) => (
                <Field
                  key={k}
                  title={t(['标题', '作者', '副标题'][i], ['Title', 'Author', 'Subtitle'][i])}
                  value={edit[k]}
                  onChange={(v) => E({ ...edit, [k]: v })}
                />
              ))}
              {picker(edit.metadata.folder || '', (folder) =>
                E({ ...edit, metadata: { ...edit.metadata, folder } }),
              )}
              {
                <details className="zs-fields" onToggle={(e) => showCitation(e.currentTarget.open)}>
                  <summary>{t('文献信息 · Zotero', 'Citation details · Zotero')}</summary>
                  {citationOpen && (
                    <>
                      <small>
                        {t(
                          '只填写已核实的信息。多名作者可用分号隔开。',
                          'Enter verified fields only. Separate authors with a semicolon.',
                        )}
                      </small>
                      <Picker
                        label={t('文献类型', 'Item type')}
                        value={edit.metadata.bibliography?.itemType || ''}
                        options={{
                          '': t('自动识别', 'Automatic'),
                          journalArticle: t('期刊论文', 'Journal article'),
                          conferencePaper: t('会议论文', 'Conference paper'),
                        }}
                        onChange={(itemType) =>
                          E({
                            ...edit,
                            metadata: {
                              ...edit.metadata,
                              bibliography: { ...edit.metadata.bibliography, itemType },
                            },
                          })
                        }
                      />
                      {[
                        ['doi', 'DOI', 'DOI'],
                        ['publicationTitle', '期刊或会议录', 'Journal or proceedings'],
                        ['date', '发表时间', 'Publication date'],
                        ['volume', '卷', 'Volume'],
                        ['issue', '期', 'Issue'],
                        ['pages', '页码', 'Pages'],
                      ].map(([field, zh, en]) => (
                        <Field
                          key={field}
                          title={t(zh, en)}
                          maxLength={500}
                          value={
                            edit.metadata.bibliography?.[field] ??
                            edit.metadata.zotero?.[field] ??
                            edit.metadata[field] ??
                            ''
                          }
                          onChange={(value) =>
                            E({
                              ...edit,
                              metadata: {
                                ...edit.metadata,
                                bibliography: { ...edit.metadata.bibliography, [field]: value },
                              },
                            })
                          }
                        />
                      ))}
                    </>
                  )}
                </details>
              }
              <p>SHA-256 · {edit.id.slice(0, 16)}</p>
              {Array.isArray(edit.metadata.legacySources) && edit.metadata.legacySources.length > 1 && (
                <details>
                  <summary>
                    {t('旧站来源', 'Web sources')} · {edit.metadata.legacySources.length}
                  </summary>
                  <ol>
                    {edit.metadata.legacySources.map((source, i) => (
                      <li key={i}>
                        {[source?.collection, source?.title, source?.author].filter(Boolean).join(' · ')}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {edit.metadata.zotero && (
                <Btn
                  onClick={() =>
                    call('connect.backlink', {
                      paper: edit.id,
                      key: edit.metadata.zotero.parent || edit.metadata.zotero.key,
                      server: edit.metadata.zotero.server,
                    }).catch(toast)
                  }
                >
                  Zotero ↗
                </Btn>
              )}
            </>
          )}
          <footer>
            {edit.name != null ? (
              folders.find((a) => a.id === edit.id) && (
                <Btn
                  className="danger"
                  onClick={async () => {
                    if (
                      confirm(
                        t('删除课题夹并移出所有论文？', 'Delete this collection and keep its papers?'),
                      )
                    ) {
                      await call('removeFolder', { id: edit.id })
                      E(null)
                      filter('all')
                      refresh()
                    }
                  }}
                >
                  {t('删除课题', 'Delete collection')}
                </Btn>
              )
            ) : (
              <Btn className="danger" onClick={() => action([edit.id], trash ? 'purge' : 'trash')}>
                {trash ? t('永久删除', 'Delete permanently') : t('移到回收站', 'Move to Trash')}
              </Btn>
            )}
            <span className="grow" />
            {trash ? (
              <Btn onClick={() => action([edit.id], 'restore')}>{t('恢复', 'Restore')}</Btn>
            ) : (
              <Btn className="primary" disabled={!(edit.name ?? edit.title)?.trim()} onClick={save}>
                {t('保存', 'Save')}
              </Btn>
            )}
          </footer>
        </Modal>
      )}
      {notes && searchable && !pending && (
        <DeskNotes
          q={listed}
          folder={f}
          loose={!f && pref.filter === 'loose'}
          close={() => find(false)}
          enter={(book, jump) => {
            set({ offset: scroll.current.scrollTop, shelfAnchor: null })
            find(false)
            open(book, jump)
          }}
        />
      )}
      {recap && (
        <Revisit
          book={recap.book}
          close={() => revisit(null)}
          enter={(book, jump) => {
            if (recap.position) set(recap.position)
            revisit(null)
            E(null)
            open(book, jump)
          }}
        />
      )}
    </>
  )
}
