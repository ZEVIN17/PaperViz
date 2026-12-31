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
  const { t, lang, config: c, C } = useApp()
  const setup = mode === 'setup'
  const vault = mode !== 'collection'
  const zotero = mode !== 'vault'
  const [revision, refresh] = useState(0)
  const [preferred, prefer] = useState('')
  const [layout, organize] = useState(c.workspaceLayout || 'flat')
  const [chosen, choose] = useState(undefined)
  const [notes, includeNotes] = useState(true)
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
  const busy = !!task || disabled
  const connected = [
    c.vault && !changed && (c.workspaceLayout && target?.independent ? 'Markdown' : 'Obsidian'),
    c.collection && 'Zotero',
  ]
    .filter(Boolean)
    .join(' · ')
  const collectionLabels = React.useMemo(() => labels(plan?.items || [], t), [plan, lang])
  useEffect(() => {
    onChange?.({ busy: !!task, label: connected, ready: !!connected })
  }, [task, connected, onChange])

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
      if (result?.provider) C(result)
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
  const instruction = changed
    ? t(
        '原位置不可用或已变化。请重连后确认位置。',
        'Location unavailable or changed. Reconnect and confirm it.',
      )
    : target?.saved
      ? t('沿用上次选择的目录', 'Your previous folder')
      : target?.reuse
        ? t('优先复用已有的 PaperViz 目录', 'Reusing an existing PaperViz folder')
        : standalone
          ? t('独立 Markdown 库，可直接用 Obsidian 打开', 'A separate Markdown folder for Obsidian')
          : t('推荐最近使用的 Obsidian 库', 'Your most recent available vault')
  const pending = task === 'workspace' || task === 'collection'
  const feedbackRef = useRef()
  useEffect(() => {
    if (notice || pending) feedbackRef.current?.scrollIntoView({ block: 'nearest' })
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
            : activeReferences && !activeNotes
              ? suggested
                ? t('连接此集合', 'Connect collection')
                : t('创建并连接集合', 'Create and connect')
              : t('确认并自动配置', 'Confirm automatic setup')}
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
      {vault && (
        <section className="ll-block">
          <LibraryTitle
            icon={FolderOpen}
            title={t('Obsidian 与本地笔记', 'Obsidian & local notes')}
            disabled={busy}
            chosen={notes}
            toggle={setup && showVault && target?.ticket && includeNotes}
          >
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
              {showVault && <span>{instruction}</span>}
              {selected && (
                <bdi className="ll-path">
                  {selected}
                  {target?.root?.includes('\\') ? '\\' : '/'}PaperViz
                </bdi>
              )}
              {showVault && notes && target?.ticket && (
                <>
                  <span>
                    {t(
                      '每篇论文生成一份 Markdown，自动更新题录、研究主题、阅读页、便笺（含归档）、图片和标注。PDF 和对话留在书库。',
                      'Creates a Markdown note per paper. Syncs citations, topics, last page, notes (including archived), images and highlights. PDFs and chats stay in your library.',
                    )}
                  </span>
                  <details className="ll-custom">
                    <summary>
                      {customize
                        ? t('选择其他库或整理方式', 'Choose a vault or layout')
                        : t('自定义整理方式', 'Customize layout')}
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
                          '现有文件保留原位。改写前保留至多三份本机备份，外部冲突和删除需核对。',
                          'Existing files stay in place. Up to three prior versions stay on this device. Conflicts and removals pause sync.',
                        )}
                      </span>
                    </div>
                  </details>
                </>
              )}
              {c.mirror && setup && (
                <>
                  <span>
                    {changed
                      ? t('同步已暂停', 'Sync paused')
                      : t(
                          '已开启自动同步。可在「我的思考」下自由书写。',
                          'Sync is on. Add your own writing under “My reflections”.',
                        )}
                  </span>
                  <div className="row wrap">
                    {!changed && (
                      <Btn disabled={busy} icon={FolderOpen} onClick={() => action('workspaceReveal')}>
                        {t('打开目录', 'Show folder')}
                      </Btn>
                    )}
                    {target?.known && c.workspaceLayout && !changed && (
                      <Btn
                        disabled={busy}
                        onClick={() => action('obsidian', { note: 'PaperViz/Start.md' })}
                      >
                        {t('在 Obsidian 打开', 'Open in Obsidian')}
                      </Btn>
                    )}
                    <Btn disabled={busy} onClick={() => action('mirrorDisable')}>
                      {t('停用自动同步', 'Stop automatic sync')}
                    </Btn>
                  </div>
                  {!target?.known && c.workspaceLayout && !changed && (
                    <span>
                      {t(
                        '首次在 Obsidian 选择「打开本地仓库」，选取上方 PaperViz 文件夹的父目录。',
                        'In Obsidian choose “Open folder as vault” and select the parent of the PaperViz folder above.',
                      )}
                    </span>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}
      {zotero && (
        <section className="ll-block">
          <LibraryTitle
            icon={BookMarked}
            title={t('Zotero 个人文库', 'Zotero personal library')}
            disabled={busy}
            chosen={references}
            toggle={setup && hasZotero && includeReferences}
          >
            <Btn disabled={busy || collections.loading} icon={RefreshCw} onClick={check}>
              {t('重新检测', 'Check again')}
            </Btn>
            {c.collection && (
              <Btn disabled={busy} onClick={() => action('disconnect', { provider: 'collection' })}>
                {t('断开集合', 'Disconnect collection')}
              </Btn>
            )}
          </LibraryTitle>
          {c.collection && (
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
          {!setup && c.collection && !c.collection.pending && plan?.suggested === c.collection.key && (
            <CollectionPaper key={c.collection.key} collection={c.collection} disabled={busy} />
          )}
          {collections.loading && <span>{t('正在检测本机文库…', 'Checking your local library…')}</span>}
          {collections.error && (
            <span>
              {offline && setup
                ? t(
                    '未检测到运行中的 Zotero。可稍后在设置中连接。',
                    'Zotero is not running. Connect later in Settings.',
                  )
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
          {selecting && (
            <>
              {plan.ambiguous && (
                <span>
                  {t(
                    '有多个同名集合，请按路径和编号选择。',
                    'Choose between matching names by path and key.',
                  )}
                </span>
              )}
              {plan.items.length > 0 && (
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
                      ? { ...collectionLabels, '': t('新建 PaperViz 集合', 'Create a PaperViz collection') }
                      : collectionLabels
                  }
                />
              )}
              {localCreate && (
                <span>
                  {t(
                    '将在个人文库新建空的 PaperViz 集合。请在 Zotero 弹窗中允许一次，已有条目保持原样。',
                    'Creates an empty PaperViz collection. Choose Allow in Zotero. Existing items stay unchanged.',
                  )}
                </span>
              )}
              {suggested && (
                <span>
                  {t(
                    '连接后可以在设置里按集合检索和导入，保留原有文献。',
                    'Search and import from this collection in Settings. Your references stay in place.',
                  )}
                </span>
              )}
              {!suggested && plan.webOption && (
                <>
                  <span>
                    {t(
                      '此版 Zotero 仅支持本机读取。可在个人文库新建 PaperViz 集合后重新检测，或使用已同步的账户。',
                      'This Zotero version has read-only local access. Create PaperViz in your personal library and check again, or use your synced account.',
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
                          '仅向 api.zotero.org 核对密钥和个人集合，创建或复用 PaperViz。需要与本机相同账户的个人文库读写权限。密钥用后不保存，可在 Zotero 撤销。',
                          'PaperViz checks your key and collections at api.zotero.org, then creates or reuses PaperViz. Grant personal library read and write for the same signed-in account. The key is never saved. Revoke it in Zotero afterwards.',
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
        <span ref={feedbackRef} className="ll-status" role="status">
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
        <span ref={feedbackRef} className="ll-status" role="status">
          <Check size={16} />
          {t('配置已验证', 'Setup verified')}
        </span>
      )}
      {preview && <MirrorPreview layout={layout} close={() => show(false)} />}
    </div>
  )
}
