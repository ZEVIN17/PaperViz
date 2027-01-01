import React, { useState, useEffect, useRef } from 'react'
import { Btn, Field, useApp, call } from './ui'
import { RefreshCw } from 'lucide-react'

const labels = {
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
export default function ZoteroSync({ collection }) {
  const { t } = useApp()
  const [state, set] = useState({ phase: 'off' }),
    [folders, choose] = useState(true),
    [key, secret] = useState(''),
    [pending, wait] = useState(false),
    [page, turn] = useState(0)
  const seq = useRef(0)
  const text = (code) => t(...(labels[code] || labels.request))
  const { phase, stats: s, enabled, error, ticket } = state
  const busy = pending || ['running', 'authorizing', 'previewing'].includes(phase)
  async function run(action, data = {}) {
    const n = ++seq.current
    if (action !== 'status') wait(true)
    if (action === 'preview') secret('')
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
  if (collection.pending) return null
  const web = !collection.server
  return (
    <details className="zs">
      <summary>
        {text(phase)}
        {s?.count > 0 ? ' · ' + s.count : ''}
      </summary>
      <section className="zr">
        <p>
          {t('本机全部论文 ↔ 个人文库', 'All local papers ↔ My Library')} /{' '}
          <strong>{collection.name}</strong>
        </p>
        {!enabled && phase !== 'paused' && (
          <>
            {!ticket && (
              <>
                <small>
                  {t(
                    '预览会读取个人文库题录用于去重，并核对授权目录中的 PDF。跳过内置样例和废纸篓。',
                    'Preview checks personal library metadata and authorized PDFs for duplicates. Built-in samples and trash are excluded.',
                  )}
                </small>
                <small>
                  {t(
                    '在 Zotero 设置 → 高级中打开数据目录，然后选择其中的 storage 文件夹。',
                    'In Zotero Settings → Advanced, open the data directory and choose its storage folder.',
                  )}
                </small>
                {!ticket && (
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={folders}
                      onChange={(e) => choose(e.target.checked)}
                    />{' '}
                    {t('同步课题与一级子集合', 'Sync folders and direct subcollections')}
                  </label>
                )}
              </>
            )}
            {web && (
              <strong>
                {t(
                  '网页模式会向 Zotero 上传题录与 PDF，并占用云端额度。请先同步客户端。',
                  'Web mode sends metadata and PDFs to Zotero and uses cloud storage. Sync Zotero first.',
                )}
              </strong>
            )}
            {web && !ticket && (
              <Field
                type="password"
                title={t('个人文库读写密钥', 'Personal library read/write key')}
                value={key}
                onChange={secret}
                autoComplete="off"
                maxLength={64}
              />
            )}
            {!ticket && (
              <Btn
                disabled={busy || (web && !key)}
                onClick={() => run('preview', { allow: true, folders, webKey: key })}
              >
                {t('选择 storage 并预览', 'Choose storage and preview')}
              </Btn>
            )}
          </>
        )}
        {s && (
          <>
            <div className="zs-counts">
              {[
                ['new', '新建题录', 'New items'],
                ['attach', '补附件', 'Add PDFs'],
                ['reuse', '复用', 'Reuse'],
                ['pull', '导入', 'Import'],
                ['folders', '新建分类', 'New folders'],
                ['count', '待核对', 'Review'],
              ].map(([k, zh, en]) => (
                <div key={k}>
                  <strong>{s[k]}</strong>
                  <small>{t(zh, en)}</small>
                </div>
              ))}
            </div>
            <small>
              {t('本轮检查', 'Checked')} {s.done} / {s.total} · {t('预计复制', 'Estimated copies')}{' '}
              {s.bytes > 0 && s.bytes < 1048576
                ? Math.ceil(s.bytes / 1024) + ' KB'
                : (s.bytes / 1048576).toFixed(1) + ' MB'}
            </small>
          </>
        )}
        {state.lastSuccess > 0 && (
          <small>
            {t('上次完成', 'Last completed')} {new Date(state.lastSuccess).toLocaleString()}
          </small>
        )}
        {ticket && (
          <small>
            {t(
              '开启后持续同步原件与题录，授权密钥由系统加密保存。新版 Zotero 请选择「始终允许」。Zotero 可能按其设置上传副本。',
              'Enabling sync copies originals and citations continuously and stores an encrypted key. Choose Always Allow locally. Zotero may upload copies according to your settings.',
            )}
          </small>
        )}
        <small>
          {t(
            '不联动删除。笔记、对话和译文不参与同步。',
            'Deletions never propagate. Notes, chats and translations are excluded.',
          )}
        </small>
        <div className="row wrap zs-actions">
          {ticket && (
            <Btn className="primary" disabled={busy} onClick={() => run('enable', { allow: true, ticket })}>
              {web
                ? t('授权上传并同步', 'Authorize upload and sync')
                : t('授权并开启同步', 'Authorize and sync')}
            </Btn>
          )}
          {enabled && (
            <Btn icon={RefreshCw} disabled={busy} onClick={() => run('sync')}>
              {t('立即同步', 'Sync now')}
            </Btn>
          )}
          {enabled && <Btn onClick={() => run('pause')}>{t('暂停', 'Pause')}</Btn>}
          {phase === 'paused' && <Btn onClick={() => run('resume')}>{t('恢复同步', 'Resume')}</Btn>}
          {(phase !== 'off' || busy) && (
            <Btn onClick={() => run('stop')}>
              {enabled || phase === 'paused'
                ? t('关闭并清除授权', 'Stop and forget key')
                : t('取消', 'Cancel')}
            </Btn>
          )}
        </div>
        <div role="status">{error ? text(error) : busy ? text(phase) : ''}</div>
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
