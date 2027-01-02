import { zoteroState, syncLabel } from './sync-state'
import './zotero-settings.css'
import React, { useState, useEffect, useRef } from 'react'
import { Btn, Field, Picker, useApp, call } from './ui'
import { RefreshCw } from 'lucide-react'

export const modes = (t) => ({
  manage: t('完整管理（推荐）', 'Full management (recommended)'),
  sync: t('双向同步', 'Two-way sync'),
  import: t('仅导入', 'Import only'),
})
const labels = {
  samePDF: [
    '书桌已有同一 PDF，关联后按当前权限同步。',
    'This PDF is already on your desk. Linking applies current sync permissions.',
  ],
  linkExisting: ['关联并同步', 'Link and sync'],
  outside: ['在其他集合发现同一论文', 'Same paper found in another collection'],
  link: ['加入此集合', 'Add to this collection'],
  writing: ['笔记或标注有改动，请核对', 'Review note or highlight changes'],
  externalNote: ['Zotero 中有新笔记或标注', 'New Zotero note or highlight'],
  copy: ['另存为便笺', 'Save a note copy'],
  skip: ['跳过此条', 'Skip this entry'],
  invalidDOI: ['请检查 DOI', 'Check the DOI'],
  deletion: [
    '移除状态有变化，已保留资料，请核对两端',
    'Removal could not be verified. Check both libraries.',
  ],
  off: ['双向同步论文和 PDF', 'Sync papers and PDFs both ways'],
  ready: ['检查同步预览', 'Review sync preview'],
  previewing: ['正在比对文献…', 'Comparing papers…'],
  authorizing: ['请在 Zotero 确认授权', 'Approve in Zotero'],
  idle: ['已启用双向同步', 'Two-way sync on'],
  running: ['正在同步…', 'Syncing…'],
  paused: ['同步已暂停', 'Sync paused'],
  error: ['同步需要处理', 'Sync needs attention'],
  scope: ['集合或书库已更换，请重新连接。', 'Collection or library changed. Reconnect.'],
  secure: ['系统安全存储不可用，未能读取或保存授权。', 'Unable to access the system key store.'],
  offline: [
    '等待 Zotero 启动或网络恢复，任务已保留。',
    'Waiting for Zotero or the network. Changes are queued.',
  ],
  quota: ['Zotero 存储空间不足。释放空间后重试。', 'Zotero storage is full. Free space and retry.'],
  busy: ['Zotero 正忙，稍后会继续。', 'Zotero is busy. Retrying later.'],
  permission: [
    '请重新授权。本机连续写入需选择「始终允许」，网页需个人文库读写权限。',
    'Authorize again. Choose Always Allow locally, or grant read/write access for the web.',
  ],
  storage: [
    '请选择 Zotero 数据目录下的 storage 文件夹。链接文件请用手动导入。',
    'Select storage inside the Zotero data directory. Import linked files manually.',
  ],
  request: ['未能核实结果。请检查连接再重试。', 'Could not verify sync. Check the connection and retry.'],
  changed: ['资料刚刚变化，正在重新核对。', 'Library changed. Checking again.'],
  missing: ['未找到条目或附件', 'Missing item or file'],
  waiting: [
    '等待本地 PDF，可在 Zotero 下载后重试',
    'Waiting for a local PDF. Download in Zotero and retry.',
  ],
  noPDF: ['仅有题录，待添加 PDF', 'Citation only. Waiting for a PDF.'],
  file: ['文件异常或指纹不符，已保留原件', 'File changed or invalid. Original preserved.'],
  duplicate: ['可能重复，请核对后重试', 'Possible duplicate. Review and retry.'],
  multiple: ['多份附件，请选择要导入的 PDF', 'Multiple attachments. Choose a PDF to import.'],
  doi: ['首页识别到可能的 DOI，请核实后再写入', 'Possible DOI on page one. Verify before saving.'],
  useDOI: ['使用此 DOI', 'Use this DOI'],
  skipDOI: ['不使用 DOI', 'Omit DOI'],
  candidate: ['题名或 DOI 匹配，请核对关联', 'Title or DOI match. Check this association.'],
  edition: ['可能为另一版本，请核对', 'Possible other edition. Review before adding.'],
  editionChanged: [
    '原附件已变化。请在已关联论文中比对版本。',
    'Attachment changed. Compare editions in Linked papers.',
  ],
  foreign: ['关联来自其他文库，已跳过', 'Linked to another library. Skipped.'],
  removed: ['已移出同步范围，保留两边现状', 'Removed from sync. Both sides left unchanged.'],
  folder: ['课题重名或集合已移除，请核对', 'Ambiguous or removed collection. Check folders.'],
  rename: ['课题名称冲突', 'Collection name conflict'],
  move: ['课题归属冲突', 'Collection membership conflict'],
  metadata: ['题录有差异，依次显示书桌与 Zotero 信息', 'Different metadata. Desk first, then Zotero.'],
  keep: ['保留各自内容', 'Keep both unchanged'],
  pull: ['采用 Zotero', 'Use Zotero'],
  push: ['采用书桌内容', 'Use desk values'],
  attach: ['追加独立附件', 'Add as separate attachment'],
  separate: ['作为新文献', 'Create separate item'],
  ENOSPC: ['磁盘空间不足', 'Disk full'],
  EEXIST: ['原件已存在，未覆盖', 'Existing original preserved'],
}
const query = (data) => call('connect.zoteroSync', data)
export default function ZoteroSync({
  collection,
  setup = false,
  onBusy,
  onReview,
  disabled,
  initialMode = 'manage',
  automatic = false,
}) {
  const { t } = useApp()
  const [mode, access] = useState(initialMode)
  const [range, limit] = useState('collection')
  const [shareNotes, writing] = useState(false)
  const [deletions, trash] = useState(true)
  const auto = useRef(false)
  const [state, set] = useState({ phase: 'off' }),
    [folders, choose] = useState(true),
    [key, secret] = useState(''),
    [pending, wait] = useState(false),
    [page, turn] = useState(0)
  const seq = useRef(0)
  const [suggestion, suggest] = useState(null)
  const [expanded, expand] = useState(setup && initialMode !== 'import')
  const { phase, stats: s, enabled, error, ticket } = state
  const web = !collection.server
  const locked = enabled || phase === 'paused'
  const pendingScope = !locked && !ticket && !collection.pending && phase === 'off' && expanded
  useEffect(() => {
    let live = true
    if (pendingScope && mode !== 'import')
      query({ action: 'suggest' })
        .then((result) => {
          if (live) suggest(result)
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [collection.key, pendingScope, mode])
  const text = (code) => t(...(labels[code] || labels.request))
  const working = pending || ['authorizing', 'previewing'].includes(phase)
  const busy = disabled || working || phase === 'running'
  useEffect(() => {
    onBusy?.(working)
    return () => onBusy?.(false)
  }, [working, onBusy])
  useEffect(() => {
    onReview?.(!!ticket)
    return () => onReview?.(false)
  }, [ticket, onReview])
  async function run(action, data = {}) {
    const n = ++seq.current
    if (action !== 'status') wait(true)
    if (action === 'stop') {
      turn(0)
      suggest(null)
    }
    if (action === 'preview') {
      secret('')
      if (data.suggestion) suggest(null)
    }
    try {
      const value = await query({ action, ...data })
      if (n === seq.current) set(value)
    } catch {
      if (n === seq.current) set((prev) => ({ ...prev, phase: 'error', error: 'request' }))
    } finally {
      if (n === seq.current) wait(false)
    }
  }
  useEffect(() => {
    run('status', { offset: page })
    const stop = window.pv.watch((e) => {
      if (e.type === 'zoteroSync') run('status', { offset: page })
    })
    return () => {
      stop()
      seq.current++
    }
  }, [page])
  function preview(recommended = false) {
    return run('preview', {
      allow: true,
      folders,
      mode,
      range,
      shareNotes,
      deletions,
      webKey: key,
      ...(recommended && { suggestion: suggestion.ticket }),
    })
  }
  useEffect(() => {
    if (automatic && !auto.current && !web && suggestion && !busy && pendingScope && mode !== 'import') {
      auto.current = true
      preview(true)
    }
  }, [automatic, suggestion, busy, pendingScope, web, mode])
  useEffect(() => {
    if (ticket || error || s?.count) expand(true)
  }, [ticket, error, !!s?.count])
  const ranges = {
    collection: t('仅所选集合', 'Selected collection only'),
    all: t('整个书桌与所选集合', 'Entire desk and selected collection'),
  }
  if (collection.pending) return null
  const copies = s ? s.new + s.attach + s.pull : 0
  return (
    <details className="zs" open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        {ticket
          ? t('确认同步', 'Review sync')
          : enabled
            ? modes(t)[state.mode].split(/[（(]/)[0].trim()
            : t('连接与同步', 'Connection & sync')}
        {' · '}
        {syncLabel(zoteroState(state, collection), t)}
        {web && enabled && t(' · 手动', ' · Manual')}
        {s?.count > 0 ? ' · ' + s.count : ''}
      </summary>
      <section className="zr">
        <div className="zs-heading">
          <strong>{collection.name}</strong>
          <span>
            {web ? t('Zotero 云端 · 手动同步', 'Zotero cloud · manual sync') : t('本机', 'Local')}
          </span>
          {state.directory && (
            <details>
              <summary>{t('附件目录', 'PDF folder')}</summary>
              <small className="zs-directory">{state.directory}</small>
            </details>
          )}
        </div>
        {!locked && !ticket && !working && (
          <>
            <div className="ll-options">
              <label>
                {t('连接方式', 'Access')}
                <Picker
                  label={t('连接方式', 'Access')}
                  disabled={busy}
                  options={modes(t)}
                  value={mode}
                  onChange={(v) => {
                    access(v)
                    secret('')
                  }}
                />
              </label>
              {mode !== 'import' && (
                <label>
                  {t('同步范围', 'Scope')}
                  <Picker
                    label={t('同步范围', 'Scope')}
                    disabled={busy}
                    options={ranges}
                    value={range}
                    onChange={limit}
                  />
                </label>
              )}
            </div>
            {mode === 'import' ? (
              <span>{t('检索并选择论文导入书桌。', 'Find papers and import them to your desk.')}</span>
            ) : (
              <>
                <div className="zs-permissions">
                  <label className="ll-key">
                    <input
                      disabled={busy}
                      type="checkbox"
                      checked={folders}
                      onChange={(e) => choose(e.target.checked)}
                    />
                    {t('同步课题与一级子集合', 'Sync topics and direct subcollections')}
                  </label>
                  {mode === 'manage' && (
                    <>
                      <label className="ll-key">
                        <input
                          disabled={busy}
                          type="checkbox"
                          checked={deletions}
                          onChange={(e) => trash(e.target.checked)}
                        />
                        {t('同步移入废纸篓与恢复', 'Sync trash and restore')}
                      </label>
                      <label className="ll-key">
                        <input
                          disabled={busy}
                          type="checkbox"
                          checked={shareNotes}
                          onChange={(e) => writing(e.target.checked)}
                        />
                        {t('同步便笺正文与标注', 'Share note text and highlights')}
                      </label>
                    </>
                  )}
                </div>
                {web && (
                  <>
                    <span>
                      {t('预览将读取 Zotero 云端文库。', 'Preview reads your Zotero cloud library.')}
                    </span>
                    <Field
                      type="password"
                      title={t('个人文库读写密钥', 'Personal library read/write key')}
                      value={key}
                      onChange={secret}
                      autoComplete="off"
                      maxLength={64}
                    />
                  </>
                )}
                {!suggestion && (
                  <details>
                    <summary>{t('如何选择附件目录？', 'Where are my PDFs?')}</summary>
                    <small>
                      {t(
                        '在 Zotero 设置 → 高级中打开数据目录，选择其中的 storage 文件夹。',
                        'Open the data directory in Zotero Settings → Advanced and select its storage folder.',
                      )}
                    </small>
                  </details>
                )}
                <div className="row wrap">
                  {suggestion && (
                    <Btn
                      className="secondary"
                      disabled={busy || (web && !key)}
                      onClick={() => preview(true)}
                    >
                      {t('预览同步', 'Preview sync')}
                    </Btn>
                  )}
                  <Btn
                    className={suggestion ? '' : 'secondary'}
                    disabled={busy || (web && !key)}
                    onClick={() => preview()}
                  >
                    {suggestion
                      ? t('更换目录', 'Change folder')
                      : t('选择附件目录并预览', 'Choose PDF folder and preview')}
                  </Btn>
                </div>
              </>
            )}
          </>
        )}
        {(ticket || enabled) && (
          <span>
            {[
              ranges[state.range],
              state.folders && t('含一级子集合', 'Includes subcollections'),
              state.shareNotes && t('含便笺与标注', 'Includes notes and highlights'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
        {s && (
          <>
            <div className="zs-counts">
              {[
                ['new', '添加至 Zotero', 'Add to Zotero'],
                ['attach', '补附件', 'Add PDFs'],
                ['reuse', '复用', 'Reuse'],
                ['pull', '导入书桌', 'Import to desk'],
                ['folders', '新建分类', 'New folders'],
                ['count', '待核对', 'Review'],
              ]
                .filter(([k]) => s[k] > 0)
                .map(([k, zh, en]) => (
                  <div key={k}>
                    <strong>{s[k]}</strong>
                    <small>{t(zh, en)}</small>
                  </div>
                ))}
            </div>
            {s.total === 0 ? (
              <small>{t('没有待复制的 PDF。', 'No PDFs to copy yet.')}</small>
            ) : (
              <small>
                {busy && (
                  <>
                    {t('已检查', 'Checked')} {s.done} / {s.total} ·{' '}
                  </>
                )}
                {t('预计复制', 'Estimated copies')} {copies} {t('份 PDF', copies === 1 ? 'PDF' : 'PDFs')} ·{' '}
                {s.bytes > 0 && s.bytes < 1048576
                  ? Math.ceil(s.bytes / 1024) + ' KB'
                  : (s.bytes / 1048576).toFixed(1) + ' MB'}
              </small>
            )}
          </>
        )}
        {state.lastSuccess > 0 && (
          <small>
            {t('上次完成', 'Last completed')} {new Date(state.lastSuccess).toLocaleString()}
          </small>
        )}
        {(ticket || enabled) && (
          <p className="zs-disclosure">
            {state.mode === 'manage'
              ? state.deletions
                ? t(
                    '允许管理论文、题录与 PDF，包括移入废纸篓和恢复。',
                    'Manage papers, citations and PDFs, including trash and restore.',
                  )
                : t(
                    '允许增改论文、题录与 PDF，删除不联动。',
                    'Add and edit papers, citations and PDFs. Deletions stay local.',
                  )
              : t(
                  '双向同步 PDF 与题录，删除不联动。',
                  'Sync PDFs and citations both ways. Deletions stay local.',
                )}
            {ticket && (
              <>
                <br />
                {web
                  ? t(
                      '将上传至 Zotero 云端，密钥在本机加密保存。',
                      'Uploads to Zotero cloud. Your key is encrypted locally.',
                    )
                  : t(
                      '请在 Zotero 选择「始终允许」。已开启云同步时，副本也会上传。',
                      'Choose Always Allow in Zotero. Cloud sync may upload copies.',
                    )}
              </>
            )}
          </p>
        )}
        <div className="row wrap zs-actions">
          {ticket && (
            <Btn
              className="primary"
              disabled={busy}
              onClick={() => run('enable', { allow: true, ticket, manage: state.mode === 'manage' })}
            >
              {web
                ? t('授权上传并同步', 'Authorize upload and sync')
                : t('授权并同步', 'Authorize and sync')}
            </Btn>
          )}
          {enabled && (
            <Btn icon={RefreshCw} disabled={busy} onClick={() => run('sync')}>
              {t('立即同步', 'Sync now')}
            </Btn>
          )}
          {enabled && (
            <Btn disabled={disabled} onClick={() => run('pause')}>
              {t('暂停', 'Pause')}
            </Btn>
          )}
          {phase === 'paused' && (
            <Btn disabled={busy} onClick={() => run('resume')}>
              {t('恢复同步', 'Resume')}
            </Btn>
          )}
          {(phase !== 'off' || busy) && (
            <Btn disabled={disabled} onClick={() => run('stop')}>
              {enabled || phase === 'paused'
                ? t('关闭并清除本机授权', 'Stop and forget key')
                : ticket
                  ? t('调整范围', 'Change scope')
                  : t('取消', 'Cancel')}
            </Btn>
          )}
        </div>

        {(error || working) && <div role="status">{error ? text(error) : text(phase)}</div>}
        {s?.issues.map((i) => (
          <div key={i.ticket} className="zs-issue">
            <strong>{i.title}</strong>
            {i.other && <span>{i.other}</span>}
            <small>{text(i.code)}</small>
            {enabled && (
              <div className="row wrap">
                {i.choices.map((choice) => (
                  <Btn
                    key={choice}
                    disabled={busy}
                    onClick={() => run('resolve', { ticket: i.ticket, choice })}
                  >
                    {text(choice)}
                  </Btn>
                ))}
              </div>
            )}
          </div>
        ))}
        {s && (page > 0 || s.count > 25) && (
          <div className="row">
            <Btn disabled={!page} onClick={() => turn(page - 25)}>
              {t('上一页', 'Previous')}
            </Btn>
            <Btn disabled={page + 25 >= s.count} onClick={() => turn(page + 25)}>
              {t('下一页', 'Next')}
            </Btn>
          </div>
        )}
      </section>
    </details>
  )
}
