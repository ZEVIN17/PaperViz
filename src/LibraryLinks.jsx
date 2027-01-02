import ZoteroSync, { modes } from './ZoteroSync'
import { syncLabel } from './sync-state'
import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, FolderOpen, Check, RefreshCw, BookMarked, LoaderCircle } from 'lucide-react'
import { Btn, useApp, Picker, Field, call } from './ui'
import CollectionPaper from './CollectionPaper'
import { MirrorPreview } from './MirrorPreview'
import './library-links.css'

function message(error, t) {
  const text = String(error?.message || error).replace(/^.*Error: /, '')
  const split = text.split(' · ')
  return split.length === 2 ? t(...split) : text
}
function usePlan(method, active, revision) {
  const [record, update] = useState({})
  useEffect(() => {
    if (!active) return
    let live = true
    call('connect.' + method).then(
      (data) => {
        if (live) update({ data, revision })
      },
      (error) => {
        if (live) update({ error, revision })
      },
    )
    return () => {
      live = false
    }
  }, [method, active, revision])
  return record.revision === revision ? record : { loading: active }
}
function labels(items, t) {
  const byKey = new Map(items.map((row) => [row.key, row]))
  const names = new Map()
  const results = items.map((row) => {
    const seen = new Set()
    const parts = []
    for (let p = row; p && !seen.has(p.key) && seen.size < 30; p = byKey.get(p.parent)) {
      seen.add(p.key)
      parts.unshift(p.name)
    }
    const name = parts.join(' / ')
    names.set(name, (names.get(name) || 0) + 1)
    return [row.key, name]
  })
  return Object.fromEntries([
    ['', t('选择已有集合', 'Choose a collection')],
    ...results.map(([key, name]) => [key, name + (names.get(name) > 1 ? ' · ' + key : '')]),
  ])
}
function LibraryTitle({ icon: Icon, title, chosen, toggle, disabled, children }) {
  return (
    <div className="ll-title">
      {toggle ? (
        <label>
          <input
            type="checkbox"
            checked={chosen}
            disabled={disabled}
            onChange={(e) => toggle(e.target.checked)}
          />
          <strong>{title}</strong>
        </label>
      ) : (
        <>
          <Icon size={19} />
          <strong>{title}</strong>
        </>
      )}
      <span className="grow" />
      {children}
    </div>
  )
}

export function LibraryLinks({ mode = 'setup', onChange, disabled, footer, detected }) {
  const { t, lang, config: c, C, sync } = useApp()
  const setup = mode === 'setup'
  const vault = mode !== 'collection'
  const zotero = mode !== 'vault'
  const [revision, refresh] = useState(0)
  const [preferred, prefer] = useState('')
  const [layout, organize] = useState(c.workspaceLayout || 'flat')
  const [chosen, choose] = useState(undefined)
  const [notes, includeNotes] = useState(true)
  const [access, setAccess] = useState('manage')
  const [manageNotes, setManageNotes] = useState(!c.vault || !!c.manageNotes)
  const [justLinked, setJustLinked] = useState('')
  const [references, includeReferences] = useState(true)
  const [remote, web] = useState(false)
  const [key, secret] = useState('')
  const [task, start] = useState('')
  const [notice, feedback] = useState(null)
  const [preview, show] = useState(false)
  const operation = useRef(null)
  const plans = usePlan('workspacePlans', vault, revision + ':' + c.vault + ':' + c.mirror)
  const collections = usePlan('collectionPlan', zotero, revision + ':' + c.collection?.key)
  const options = plans.data?.options || []
  const target = options.find((item) => item.root === preferred) || options[0]
  const plan = collections.data
  const suggested = chosen === undefined ? plan?.suggested || '' : chosen
  const selecting = plan && !c.collection
  const changed = target?.unavailable || target?.repair
  const showVault = vault && (!c.mirror || changed || !setup)
  const localCreate = selecting && !suggested && plan.canCreate
  const webCreate = selecting && !suggested && remote && plan.webOption
  const hasZotero = !!(selecting && (suggested || localCreate || webCreate))
  const activeNotes = showVault && notes && target?.ticket
  const activeReferences = references && hasZotero
  const [review, reviewSync] = useState(false)
  const [syncBusy, syncWork] = useState(false)
  const busy = !!task || disabled || syncBusy
  const connected = [
    c.vault &&
      !changed &&
      (c.workspaceLayout && target?.independent ? 'Markdown' : 'Obsidian') +
        ' · ' +
        syncLabel(sync.vault, t),
    c.collection && 'Zotero · ' + syncLabel(sync.zotero, t),
  ]
    .filter(Boolean)
    .join(' · ')
  const collectionLabels = React.useMemo(() => labels(plan?.items || [], t), [plan, lang])
  useEffect(() => {
    onChange?.({ busy: !!task || syncBusy, label: connected, ready: !!connected, review })
  }, [task, syncBusy, connected, review, onChange])

  function reset() {
    refresh((n) => n + 1)
    choose(undefined)
    secret('')
    web(false)
  }
  function cancel() {
    const job = operation.current
    if (!job) return
    job.cancelled = true
    call('connect.' + job.kind + 'Cancel', { ticket: job.ticket }).catch(() => {})
  }
  useEffect(() => () => cancel(), [])
  async function action(method, data = {}) {
    if (busy) return
    feedback(null)
    start(method)
    try {
      const result = await call('connect.' + method, data)
      if (result && Object.hasOwn(result, 'provider')) C(result)
      if (method === 'vault' || method === 'disconnect' || method === 'mirrorDisable') {
        prefer('')
        reset()
      }
    } catch (e) {
      feedback({ error: message(e, t) })
    } finally {
      start('')
    }
  }
  async function apply() {
    if (busy || (!activeNotes && !activeReferences)) return
    const job = (operation.current = {})
    feedback(null)
    try {
      if (activeNotes) {
        Object.assign(job, { kind: 'workspace', ticket: target.ticket })
        start(job.kind)
        const next = await call('connect.workspaceEnable', {
          allow: true,
          ticket: target.ticket,
          layout,
          manage: manageNotes,
          zh: lang === 'zh',
        })
        C(next)
      }
      if (activeReferences && !job.cancelled) {
        Object.assign(job, { kind: 'collection', ticket: plan.ticket })
        start(job.kind)
        secret('')
        const next = await call('connect.collectionConnect', {
          allow: true,
          ticket: plan.ticket,
          ...(suggested ? { existing: suggested } : { create: true }),
          ...(webCreate && { webKey: key.trim() }),
        })
        setJustLinked(next.collection?.key || '')
        C(next)
      }
      if (job.cancelled) {
        feedback({
          error: t(
            '已停止。已配置的连接仍可单独断开。',
            'Stopped. Completed connections can be disconnected individually.',
          ),
        })
        reset()
      } else feedback({ ok: true })
    } catch (e) {
      feedback({ error: message(e, t) })
      reset()
    } finally {
      operation.current = null
      start('')
    }
  }
  const check = () => {
    if (zotero && c.collection) action('collectionVerify')
    feedback(null)
    reset()
  }
  const customize = options.filter((item) => !item.unavailable).length > 1
  const standalone = target?.independent && !target.known
  const selected = target?.root
  const offline =
    !detected?.zotero &&
    !detected?.profile &&
    !plans.data?.zotero &&
    !plans.data?.profile &&
    !c.collection &&
    /Start Zotero/.test(collections.error?.message)
  const pending = task === 'workspace' || task === 'collection'
  const feedbackRef = useRef()
  useEffect(() => {
    if (notice?.ok && setup && c.collection)
      feedbackRef.current
        ?.closest('.ll-connect')
        ?.querySelector('.zs')
        ?.scrollIntoView({ block: 'nearest' })
    else if (notice || pending) feedbackRef.current?.scrollIntoView({ block: 'nearest' })
  }, [notice, pending])
  const actions = (
    <div className="ll-actions row wrap">
      {(activeNotes || activeReferences || (setup && !c.mirror && plans.loading)) && (
        <Btn
          className={setup ? 'primary' : 'secondary'}
          disabled={
            busy ||
            (!activeNotes && !activeReferences) ||
            (activeReferences && webCreate && !key.trim()) ||
            collections.loading ||
            plans.loading
          }
          onClick={apply}
        >
          {activeNotes && c.vault && !activeReferences
            ? t('允许并开启自动同步', 'Allow automatic sync')
            : !setup && activeReferences
              ? t('连接集合', 'Connect collection')
              : t('确认连接', 'Connect')}
        </Btn>
      )}
      {pending && <Btn onClick={cancel}>{t('取消', 'Cancel')}</Btn>}
      {!setup && vault && (
        <Btn disabled={busy} onClick={check}>
          {t('重新检测', 'Check again')}
        </Btn>
      )}
    </div>
  )
  return (
    <div className={'ll-connect' + (setup ? ' pa-stage ll-setup' : '')} aria-busy={!!task}>
      {setup && vault && c.mirror && !changed && !plans.error ? (
        <div className="ll-title">
          <FolderOpen size={17} />
          <strong>{target?.known ? 'Obsidian' : t('本地笔记', 'Local notes')}</strong>
          <span>{syncLabel(sync.vault, t)}</span>
          <span className="grow" />
          <Btn disabled={busy} onClick={() => action('workspaceReveal')}>
            {t('打开目录', 'Show folder')}
          </Btn>
          {target?.known && c.workspaceLayout && (
            <Btn disabled={busy} onClick={() => action('obsidian', { note: 'PaperViz/Start.md' })}>
              {t('在 Obsidian 打开', 'Open in Obsidian')}
            </Btn>
          )}
        </div>
      ) : (
        vault && (
          <section className="ll-block">
            <LibraryTitle
              icon={FolderOpen}
              title={standalone ? t('本地笔记', 'Local notes') : 'Obsidian'}
              disabled={busy}
              chosen={notes}
              toggle={setup && showVault && target?.ticket && includeNotes}
            >
              {target?.known && <span>{t('已检测', 'Detected')}</span>}
              {setup && (
                <Btn
                  disabled={busy}
                  icon={FolderOpen}
                  onClick={() => action('vault', { candidate: selected })}
                >
                  {c.vault ? t('更换目录', 'Change folder') : t('选择库', 'Choose vault')}
                </Btn>
              )}
              {setup && c.vault && (
                <Btn disabled={busy} onClick={() => action('disconnect', { provider: 'vault' })}>
                  {t('断开', 'Disconnect')}
                </Btn>
              )}
            </LibraryTitle>
            {plans.loading ? (
              <span>{t('正在检测可用目录…', 'Checking folders…')}</span>
            ) : plans.error ? (
              <span role="alert">{message(plans.error, t)}</span>
            ) : (
              <>
                {changed && (
                  <span role="alert">
                    {t('原目录已变化，请重新选择。', 'Your folder changed. Choose it again.')}
                  </span>
                )}
                {showVault && (
                  <span>
                    {standalone
                      ? t(
                          '将便笺和标注整理为 Markdown，可用 Obsidian 打开。',
                          'Save notes and highlights as Markdown for Obsidian.',
                        )
                      : t('自动整理每篇论文的便笺和标注。', 'Organize notes and highlights by paper.')}
                  </span>
                )}
                {selected && notes && (
                  <details className="ll-destination">
                    <summary>
                      {t('保存位置', 'Save to')} ·{' '}
                      <bdi>{selected.split(/[\\/]/).filter(Boolean).at(-1)} / PaperViz</bdi>
                    </summary>
                    <bdi className="ll-path">
                      {selected}
                      {selected.includes('\\') ? '\\' : '/'}PaperViz
                    </bdi>
                  </details>
                )}
                {showVault && notes && target?.ticket && (
                  <>
                    <label className="ll-key">
                      <input
                        type="checkbox"
                        checked={manageNotes}
                        disabled={busy}
                        onChange={(e) => setManageNotes(e.target.checked)}
                      />
                      {t(
                        '随论文归档和恢复，笔记改动经核对后回写',
                        'Archive and restore with the paper. Review vault edits before import.',
                      )}
                    </label>
                    <details className="ll-custom">
                      <summary>
                        {customize
                          ? t('目录与整理方式', 'Choose a vault or layout')
                          : t('整理方式', 'Customize layout')}
                      </summary>
                      <div className="row wrap">
                        {customize && (
                          <Picker
                            disabled={busy}
                            label={t('笔记库', 'Notes folder')}
                            value={selected}
                            onChange={prefer}
                            options={Object.fromEntries(
                              options.filter((o) => o.ticket).map((o) => [o.root, o.root]),
                            )}
                          />
                        )}
                        <Picker
                          disabled={busy}
                          label={t('新笔记位置', 'New note location')}
                          value={layout}
                          onChange={organize}
                          options={{
                            flat: t('集中存放在 Notes', 'Together in Notes'),
                            topic: t('按课题分子目录', 'Subfolders by topic'),
                          }}
                        />
                        <Btn disabled={busy} onClick={() => show(true)}>
                          {t('预览整理范围', 'Preview library')}
                        </Btn>
                        <span>
                          {t(
                            '保留手写内容，改写前在本机备份。',
                            'Keeps handwritten content and backs up before editing.',
                          )}
                        </span>
                      </div>
                    </details>
                  </>
                )}
                {c.mirror && setup && (
                  <Btn disabled={busy} onClick={() => action('mirrorDisable')}>
                    {t('停用自动同步', 'Stop automatic sync')}
                  </Btn>
                )}
              </>
            )}
          </section>
        )
      )}
      {zotero && (
        <section className="ll-block">
          <LibraryTitle
            icon={BookMarked}
            title="Zotero"
            disabled={busy}
            chosen={references}
            toggle={setup && hasZotero && includeReferences}
          >
            {selecting && <span>{t('已检测', 'Detected')}</span>}
            {(!setup || !c.collection || c.collection.pending) && (
              <Btn disabled={busy || collections.loading} icon={RefreshCw} onClick={check}>
                {t('重新检测', 'Check again')}
              </Btn>
            )}
            {c.collection && !setup && (
              <Btn disabled={busy} onClick={() => action('disconnect', { provider: 'collection' })}>
                {t('断开集合', 'Disconnect collection')}
              </Btn>
            )}
          </LibraryTitle>
          {c.collection && (!setup || c.collection.pending) && (
            <div className="row wrap">
              <strong>{c.collection.name}</strong>
              <Btn disabled={busy} icon={ArrowUpRight} onClick={() => action('collectionOpen')}>
                {t('打开集合', 'Open collection')}
              </Btn>
              {c.collection.pending && (
                <span>
                  {t(
                    '已在网上确认。请在 Zotero 同步后打开集合。',
                    'Verified online. Sync Zotero before opening this collection.',
                  )}
                </span>
              )}
            </div>
          )}
          {setup && c.collection && !c.collection.pending && (
            <ZoteroSync
              setup
              automatic={justLinked === c.collection.key && access !== 'import' && notice?.ok}
              initialMode={justLinked === c.collection.key ? access : 'manage'}
              key={c.collection.key}
              collection={c.collection}
              onBusy={syncWork}
              onReview={reviewSync}
              disabled={!!task || disabled}
            />
          )}
          {selecting && (
            <span>
              {t(
                '连接个人文库，按集合整理论文和 PDF。',
                'Organize papers and PDFs in a personal collection.',
              )}
            </span>
          )}
          {!setup && c.collection && !c.collection.pending && plan?.suggested === c.collection.key && (
            <CollectionPaper key={c.collection.key} collection={c.collection} disabled={busy} />
          )}
          {collections.loading && <span>{t('正在检测本机文库…', 'Checking your local library…')}</span>}
          {collections.error && (
            <span>
              {offline && setup
                ? t('未检测到 Zotero，可稍后连接。', 'Zotero is not running. Connect later in Settings.')
                : message(collections.error, t)}
            </span>
          )}
          {plan?.missing && (
            <span>
              {t(
                '本机未找到原集合。请先核对账户及同步状态。',
                'Check your local account and sync. The original collection is missing.',
              )}
            </span>
          )}
          {selecting && references && (
            <>
              {plan.ambiguous && (
                <span>
                  {t(
                    '有多个同名集合，请按路径和编号选择。',
                    'Choose between matching names by path and key.',
                  )}
                </span>
              )}
              <div className="ll-options">
                {plan.items.length > 0 && (
                  <label>
                    {t('同步集合', 'Collection')}
                    <Picker
                      disabled={busy}
                      label={t('Zotero 集合', 'Zotero collection')}
                      value={suggested}
                      onChange={(v) => {
                        choose(v)
                        web(false)
                        secret('')
                        includeReferences(true)
                      }}
                      options={
                        localCreate || plan.canCreate
                          ? {
                              ...collectionLabels,
                              '': t('新建 PaperViz 集合', 'Create a PaperViz collection'),
                            }
                          : collectionLabels
                      }
                    />
                  </label>
                )}
                {setup && hasZotero && (
                  <label>
                    {t('连接方式', 'Access')}
                    <Picker
                      disabled={busy}
                      label={t('连接方式', 'Access')}
                      value={access}
                      options={modes(t)}
                      onChange={setAccess}
                    />
                  </label>
                )}
              </div>
              {setup && hasZotero && (
                <span>
                  {access === 'manage'
                    ? t('先预览，再授权修改与移入废纸篓。', 'Preview before allowing edits and trash.')
                    : access === 'sync'
                      ? t('双向更新论文，删除互不影响。', 'Sync papers both ways. Deletions stay local.')
                      : t(
                          '在书桌点 Zotero，检索并导入论文。',
                          'Use Zotero on the desk to find and import papers.',
                        )}
                </span>
              )}
              {localCreate && (
                <span>
                  {t(
                    '请在 Zotero 确认新建 PaperViz 集合。',
                    'Create an empty PaperViz collection. Allow once in Zotero.',
                  )}
                </span>
              )}
              {!suggested && plan.webOption && (
                <>
                  <span>
                    {t(
                      '本机只读。请在 Zotero 新建 PaperViz 集合，再点「重新检测」。',
                      'Local access is read-only. Create PaperViz in Zotero, then choose Check again.',
                    )}
                  </span>
                  <label className="ll-key">
                    <input
                      type="checkbox"
                      checked={remote}
                      disabled={busy}
                      onChange={(e) => {
                        web(e.target.checked)
                        secret('')
                        includeReferences(true)
                      }}
                    />
                    {t('用 Zotero 网页密钥创建集合', 'Create with a Zotero Web API key')}
                  </label>
                  {remote && (
                    <>
                      <span>
                        {t(
                          '用同一账户的个人文库读写密钥连接 api.zotero.org。密钥仅本次使用。',
                          'Use a personal library read/write key for the same account at api.zotero.org. The key is not saved.',
                        )}
                      </span>
                      <Field
                        type="password"
                        autoComplete="off"
                        disabled={busy}
                        maxLength={64}
                        title={t('个人文库密钥', 'Personal library key')}
                        value={key}
                        onChange={secret}
                      />
                      <Btn
                        disabled={busy}
                        icon={ArrowUpRight}
                        onClick={() => action('install', { provider: 'zoteroKeys' })}
                      >
                        {t('管理 Zotero 密钥', 'Manage Zotero keys')}
                      </Btn>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}
      {setup ? footer && createPortal(actions, footer) : actions}
      {pending && (
        <span
          ref={feedbackRef}
          className={setup && c.collection ? 'll-status ll-visually-hidden' : 'll-status'}
          role="status"
        >
          <LoaderCircle className="pa-spin" size={16} />
          {task === 'workspace'
            ? t('正在检查读写权限并建库…', 'Checking access and setting up…')
            : localCreate
              ? t('请在 Zotero 窗口确认…', 'Approve in the Zotero window…')
              : t('正在核对集合…', 'Verifying the collection…')}
        </span>
      )}
      {notice?.error && (
        <span ref={feedbackRef} className="ll-error" role="alert">
          {notice.error}
        </span>
      )}
      {notice?.ok && (
        <span
          ref={feedbackRef}
          className={setup && c.collection ? 'll-status ll-visually-hidden' : 'll-status'}
          role="status"
        >
          <Check size={16} />
          {t('配置已验证', 'Setup verified')}
        </span>
      )}
      {preview && <MirrorPreview layout={layout} close={() => show(false)} />}
    </div>
  )
}
