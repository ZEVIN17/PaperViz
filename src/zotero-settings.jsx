import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Btn, Field, call, useApp } from './ui'
import { LibraryLinks } from './LibraryLinks'
import Detail from './zotero-detail'
import './zotero-settings.css'

const ZoteroSync = React.lazy(() => import('./ZoteroSync'))
const stateLabel = (status, t) =>
  ({
    new: t('已关联', 'Linked'),
    checking: t('正在核对…', 'Checking…'),
    ready: t('有更新', 'Updated fields'),
    verify: t('待核对附件', 'Verify PDF'),
    same: t('题录一致', 'Up to date'),
    different: t('文件不同', 'Different PDF'),
    invalid: t('关联不完整', 'Invalid link'),
    conflict: t('来源有冲突', 'Conflict'),
    error: t('未能核对', 'Check failed'),
  })[status]
const cleanError = (e) => String(e?.message || e).replace(/^.*Error: /, '')
function Directory({ shelf, query, filter, choose, pending, disconnect, busy }) {
  const { t } = useApp()
  return (
    <>
      <Field
        title={t('检索已关联论文', 'Search linked papers')}
        type="search"
        value={query.q}
        maxLength={300}
        placeholder={t('题名、作者、DOI 或引用键', 'Title, author, DOI or citation key')}
        onChange={(q) => filter({ q, start: 0 })}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && query.q) {
            event.preventDefault()
            event.stopPropagation()
            filter({ q: '', start: 0 })
          }
          if (
            event.key === 'Enter' &&
            !busy &&
            !pending &&
            shelf.count === 1 &&
            shelf.items[0]?.id &&
            shelf.items[0].status !== 'invalid'
          ) {
            event.preventDefault()
            choose(shelf.items[0].id)
          }
        }}
      />
      <div className="row wrap">
        <small role="status">
          {t('本机查找', 'Local results')} · {shelf.count}
        </small>
        {(shelf.reviewCount > 0 || query.attention) && (
          <Btn active={query.attention} onClick={() => filter({ attention: !query.attention, start: 0 })}>
            {t('待核对', 'Needs review')} · {shelf.reviewCount}
          </Btn>
        )}
        <span className="grow" />
        {shelf.watching && (
          <Btn disabled={busy} onClick={disconnect}>
            {t('停用自动核对', 'Stop automatic checks')}
          </Btn>
        )}
      </div>
      <div className="zr-results" inert={pending} aria-busy={pending}>
        {!shelf.count && <p>{t('未找到符合条件的论文。', 'No matching papers.')}</p>}
        {shelf.items.map((item) => (
          <button
            key={item.id}
            data-paper={item.id}
            className="zr-paper"
            disabled={busy || item.status === 'invalid'}
            onClick={() => choose(item.id)}
          >
            <span>
              <b>{item.title}</b>
              <small>
                {[
                  item.citationKey ? '@' + item.citationKey : item.author,
                  item.date,
                  item.publicationTitle,
                  item.doi || item.filename,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <small>{stateLabel(item.status, t)}</small>
            <ChevronRight size={15} />
          </button>
        ))}
        {(query.start > 0 || shelf.count > 20) && (
          <div className="row wrap">
            <Btn disabled={!query.start} onClick={() => filter({ start: query.start - 20 })}>
              {t('上一页', 'Previous')}
            </Btn>
            <span>{1 + query.start / 20}</span>
            <Btn
              disabled={query.start + 20 >= shelf.count}
              onClick={() => filter({ start: query.start + 20 })}
            >
              {t('下一页', 'Next')}
            </Btn>
          </div>
        )}
      </div>
    </>
  )
}
export function ZoteroSettings({ children, busy, clear }) {
  const { t, refresh, open, config } = useApp()
  const [finding, find] = useState(false)
  const [manage, showCollection] = useState(false)
  const [linked, view] = useState(false),
    [query, search] = useState({ q: '', start: 0, attention: false })
  const [shelf, list] = useState(null),
    [row, detail] = useState(null)
  const [working, work] = useState(false),
    [msg, message] = useState(''),
    [epoch, renew] = useState(0)
  const pending = shelf?.query !== query
  const root = useRef(),
    selected = useRef(),
    returnTo = useRef(),
    inFlight = useRef(false),
    active = useRef(0)
  const reload = () => renew((n) => n + 1)
  useEffect(() => {
    let live = true
    const load = () =>
      call('connect.zoteroLinks', query)
        .then((data) => {
          if (!live) return
          if (data.start && data.start >= data.count) return search({ ...query, start: 0 })
          list({ ...data, query })
        })
        .catch((e) => {
          if (live) message(cleanError(e))
        })
    const timer = setTimeout(load, query.q ? 90 : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, epoch])
  useEffect(
    () =>
      window.pv.watch((e) => {
        // A command updates its own view. If the user has since left or
        // reopened that view, the event must still settle a pending list.
        if (e.type !== 'references' || (inFlight.current && selected.current === e.paper)) return
        reload()
        if (selected.current === e.paper) select(e.paper, false)
      }),
    [],
  )
  useEffect(
    () => () => {
      active.current++
    },
    [],
  )
  const goTop = () => {
    const pane = root.current?.closest('.config')
    if (pane) pane.scrollTop = 0
  }
  useLayoutEffect(() => {
    if (!linked) return
    if (row) {
      const back = root.current.querySelector('button')
      back?.focus({ preventScroll: true })
      goTop()
    } else if (returnTo.current) {
      const button = root.current.querySelector('[data-paper="' + returnTo.current + '"]')
      ;(button ?? root.current.querySelector('input[type=search]'))?.focus()
      returnTo.current = null
    } else goTop()
  }, [linked, row?.id])
  useLayoutEffect(() => {
    // A just-adopted citation key may remove the previously focused
    // search result. Keep keyboard focus inside the active search pane.
    if (linked && !row && document.activeElement === document.body)
      root.current?.querySelector('input[type=search]')?.focus()
  }, [shelf])
  async function select(id, clear = true) {
    const seq = ++active.current
    if (clear) message('')
    try {
      const item = await call('connect.zoteroDetail', { paper: id })
      if (seq !== active.current) return
      selected.current = id
      detail(item)
    } catch (e) {
      if (seq === active.current) message(cleanError(e))
    }
  }
  function back() {
    active.current++
    inFlight.current = false
    returnTo.current = selected.current
    selected.current = null
    detail(null)
    work(false)
    message('')
    reload()
  }
  function switchView(show, search = false) {
    find(search)
    showCollection(false)
    clear()
    selected.current = null
    back()
    view(show)
    goTop()
  }
  async function visit(id) {
    const seq = ++active.current
    try {
      const paper = await call('open', { id })
      if (seq !== active.current) return
      if (!paper || paper.deleted) throw Error(t('论文已移除。', 'Paper removed.'))
      await open(paper)
    } catch (e) {
      if (seq === active.current) message(cleanError(e))
    }
  }
  async function run(op, data = {}) {
    const seq = ++active.current
    inFlight.current = true
    work(true)
    message('')
    try {
      const result = await call('connect.' + op, { paper: row?.id, ticket: row?.ticket, ...data })
      if (op === 'zoteroApply' || result?.file?.added || result?.alternative?.added) await refresh()
      if (seq !== active.current) return
      if (result?.saved) detail(result)
      if (op === 'disconnect' && row) {
        const current = await call('connect.zoteroDetail', { paper: row.id })
        if (seq === active.current) detail(current)
      }
      if (op === 'zoteroApply')
        message(t('题录已更新，阅读进度未变。', 'Reference updated. Reading progress kept.'))
    } catch (e) {
      if (seq !== active.current) return
      message(cleanError(e))
      if (row) {
        const current = await call('connect.zoteroDetail', { paper: row.id }).catch(() => null)
        if (seq === active.current) detail(current)
      }
    } finally {
      if (seq === active.current) {
        inFlight.current = false
        work(false)
        reload()
      }
    }
  }
  return (
    <>
      {!row && (
        <div className="zr-tabs row wrap">
          <Btn disabled={busy} active={!linked && !finding} onClick={() => switchView(false)}>
            {t('连接与同步', 'Connection & sync')}
          </Btn>
          <Btn disabled={busy} active={!linked && finding} onClick={() => switchView(false, true)}>
            {t('检索 Zotero', 'Find in Zotero')}
          </Btn>
          {!!shelf && (shelf.total > 0 || shelf.watching || linked) && (
            <Btn disabled={busy} active={linked} onClick={() => switchView(true)}>
              {t('已关联论文', 'Linked papers')} · {shelf.total}
            </Btn>
          )}
          {!!shelf?.reviewCount && !linked && (
            <small>
              {t('待核对', 'Needs review')} · {shelf.reviewCount}
            </small>
          )}
        </div>
      )}
      {!linked ? (
        finding ? (
          children
        ) : (
          <>
            {!config.collection ? (
              <LibraryLinks mode="collection" disabled={busy} />
            ) : (
              <details
                className="ll-collection"
                onToggle={(event) => showCollection(event.currentTarget.open)}
              >
                <summary>
                  {config.collection
                    ? t('已连接集合', 'Connected collection') + ' · ' + config.collection.name
                    : t('连接或新建 Zotero 集合', 'Connect or create a Zotero collection')}
                </summary>
                {manage && <LibraryLinks mode="collection" disabled={busy} />}
              </details>
            )}
            {config.collection && (
              <React.Suspense fallback={null}>
                <ZoteroSync key={config.collection.key} collection={config.collection} />
              </React.Suspense>
            )}
          </>
        )
      ) : (
        <section
          className="zr"
          ref={root}
          onKeyDown={(e) => {
            if (row && e.key === 'Escape' && !e.isComposing) {
              e.preventDefault()
              e.stopPropagation()
              back()
            }
          }}
        >
          {row ? (
            <Detail
              label={stateLabel(row.status, t)}
              row={row}
              run={run}
              leave={back}
              busy={working}
              visit={visit}
            />
          ) : (
            <Directory
              shelf={shelf}
              query={query}
              pending={pending}
              filter={(patch) => search({ ...query, ...patch })}
              choose={select}
              busy={working}
              disconnect={() => run('disconnect', { provider: 'zotero' })}
            />
          )}
          <div className="zr-message" role="status">
            {working ? t('正在核对…', 'Checking…') : msg === row?.error ? '' : msg}
          </div>
        </section>
      )}
    </>
  )
}
