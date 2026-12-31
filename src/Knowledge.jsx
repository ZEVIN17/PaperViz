import React, { useEffect, useState } from 'react'
import {
  ChevronRight,
  FolderOpen,
  RefreshCw,
  ArrowUpRight,
  History,
  FileDown,
  ShieldCheck,
} from 'lucide-react'
import { useApp, call, Btn, Picker, Modal } from './ui'
import { LibraryLinks } from './LibraryLinks'
import { MirrorPreview } from './MirrorPreview'
import './knowledge.css'

export function useLibraries() {
  const [libraries, update] = useState({ vaults: [] })
  useEffect(() => {
    let active = true
    call('connect.libraries')
      .then((data) => {
        if (active) update(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  return libraries
}
export function VaultPath({ value }) {
  return (
    <details className="pv-vault-path">
      <summary title={value}>{value.split(/[\\/]/).filter(Boolean).at(-1) || value}</summary>
      <span>{value}</span>
    </details>
  )
}
export function VaultPicker({ busy, choose, libraries }) {
  const { t, config } = useApp()
  const [candidate, change] = useState('')
  const list = libraries.vaults
  return (
    <>
      {!config.vault && list.length > 0 && (
        <label className="pv-vault-picker">
          {t('发现已有库', 'Known vaults')}
          <Picker
            disabled={busy}
            label={t('选择起始目录', 'Starting folder')}
            value={candidate || list[0]}
            onChange={change}
            options={Object.fromEntries(list.map((file) => [file, file]))}
          />
        </label>
      )}
      <Btn
        disabled={busy}
        icon={FolderOpen}
        className={config.vault ? 'secondary' : 'primary'}
        onClick={() => choose({ candidate: config.vault || candidate || list[0] })}
      >
        {config.vault ? t('更换目录', 'Change folder') : t('选择库', 'Choose vault')}
      </Btn>
    </>
  )
}

export function MirrorPermission({ busy, run }) {
  const { t, lang, config: c } = useApp()
  const [preview, show] = useState(false)
  if (!c.vault) return null
  return (
    <div className="pv-mirror-permission">
      <div className="row">
        <ShieldCheck size={16} />
        <strong>
          {c.mirror
            ? t('自动同步已开启', 'Automatic sync on')
            : t('自动整理阅读笔记', 'Organize reading notes')}
        </strong>
      </div>
      <span className="pa-caption">
        {c.mirror
          ? t(
              '可在「' +
                (c.mirrorLanguage === 'en' ? 'My reflections' : '我的思考') +
                '」下书写。停用或更换目录会保留已写入的文件。',
              'Write under “' +
                (c.mirrorLanguage === 'zh' ? '我的思考' : 'My reflections') +
                '”. Switching folders or stopping sync leaves your files in place.',
            )
          : t(
              '允许读写此库的 PaperViz 文件夹。整座书库现有和以后的便笺（含归档）、图片与标注会按论文合成 Markdown，含题录和课题。冲突或本机删除时暂停。改写前本机保留最多三份完整旧稿，含手写区。会话和查词记录不参与。',
              'Allow access to the PaperViz folder here. Sync existing and future notes (including archived notes), images and highlights across this library. One Markdown file per paper includes references and topics. Conflicts and deletions pause updates. Up to three prior copies, including personal sections, are kept locally. Chats and lookups stay local.',
            )}
      </span>
      <div className="row wrap">
        <Btn
          disabled={busy}
          className={c.mirror ? '' : 'secondary'}
          onClick={() =>
            c.mirror
              ? run('mirrorDisable')
              : run('mirrorEnable', { allow: true, vault: c.vault, zh: lang === 'zh' })
          }
        >
          {c.mirror
            ? t('停用自动同步', 'Stop automatic sync')
            : t('允许并开启自动同步', 'Allow automatic sync')}
        </Btn>
        <Btn disabled={busy} onClick={() => show(true)}>
          {t('预览同步范围', 'Preview sync scope')}
        </Btn>
      </div>
      {preview && <MirrorPreview close={() => show(false)} />}
    </div>
  )
}
function label(item, t) {
  if (item.duplicateTitle) return t('多个副本', 'Multiple copies')
  return {
    synced: item.external ? t('含外部修改', 'External edits') : t('已同步', 'Synced'),
    paused: t('待确认删除', 'Deletion on hold'),
    pending: t('待写入', 'Pending'),
    missing: t('文件位置已变', 'File missing'),
    offline: t('稍后重试', 'Will retry'),
    conflict: t('需要核对', 'Check changes'),
  }[item.state]
}

// Show the divergent range first. Full original Markdown remains selectable below.
function changes(before, after) {
  const a = before.replaceAll('\r\n', '\n').split('\n'),
    b = after.split('\n')
  let lo = 0,
    hi = 0
  while (lo < a.length && a[lo] === b[lo]) lo++
  while (hi < a.length - lo && hi < b.length - lo && a.at(-hi - 1) === b.at(-hi - 1)) hi++
  return [a, b].map((lines) =>
    lines
      .slice(lo, lines.length - hi)
      .join('\n')
      .trim(),
  )
}
function Review({ entry, close, run, busy }) {
  const { t } = useApp()
  const { paper, note, approval, versions } = entry
  const [warning, W] = useState('')
  if (entry.copies) {
    return (
      <Modal wide title={t('核对笔记副本', 'Review note copies')} close={close}>
        <div className="scroll pv-mirror-review">
          <strong>{entry.duplicateTitle}</strong>
          <p>
            {entry.total > 1
              ? t(
                  '多份文件带有这篇论文的标记，已暂停写入。请先备份并核对内容，只把要继续同步的一份留在 PaperViz 文件夹中。将其他副本移到该文件夹外。',
                  'Sync paused because several files contain this paper’s marker. Back up and compare the files. Keep the one you want to sync in the PaperViz folder and move the other copies outside it.',
                )
              : t(
                  '文件位置已变化，请重新同步以确认。',
                  'The files have moved. Sync again to check their locations.',
                )}
          </p>
          {entry.copies.length > 0 && (
            <ol className="pv-mirror-copies">
              {entry.copies.map((name) => (
                <li key={name}>
                  <bdi>{name}</bdi>
                </li>
              ))}
            </ol>
          )}
          {entry.total > entry.copies.length && (
            <small>
              {t(
                '仅列出前 12 份，共 ' + entry.total + ' 份。',
                'Showing the first 12 of ' + entry.total + ' files.',
              )}
            </small>
          )}
          <div className="row wrap">
            <Btn className="primary" disabled={busy} onClick={() => run('mirrorSync', {}, close)}>
              {t('重新同步', 'Sync again')}
            </Btn>
            <Btn disabled={busy} onClick={close}>
              {t('稍后处理', 'Later')}
            </Btn>
          </div>
        </div>
      </Modal>
    )
  }
  const [remote, local] = changes(entry.managed || '', entry.proposed)
  return (
    <Modal wide title={t('核对阅读笔记', 'Review reading note')} close={close}>
      <div className="scroll pv-mirror-review">
        <small>{note}</small>
        <div className="row wrap">
          <strong>{label(entry, t)}</strong>
          {entry.current && (
            <Btn icon={ArrowUpRight} onClick={() => run('obsidian', { note })}>
              {t('在 Obsidian 打开', 'Open in Obsidian')}
            </Btn>
          )}
        </div>
        {approval && (
          <p>
            {t(
              '确认后，外部管理段会完整移到文末「已保留的上个版本」，再写入本机版本。其余内容保持原样。',
              'Keep both moves the existing managed section to the end of the file, then writes the local version. Your other text stays in place.',
            )}
          </p>
        )}
        {entry.recoverable && (
          <>
            <p>
              {t(
                '上次写入中断。可把核验过的稿件放回原处，不会覆盖已有文件。',
                'The last write was interrupted. Restore the verified file only if the original path is still empty.',
              )}
            </p>
            <div className="row wrap">
              <Btn
                className="primary"
                disabled={busy}
                onClick={() => run('mirrorRecover', { paper, confirm: true }, close)}
              >
                {t('将稿件放回原处', 'Restore verified file')}
              </Btn>
            </div>
          </>
        )}
        {entry.state === 'missing' && !entry.recoverable && (
          <p>
            {t(
              '把原文件放回 PaperViz/Notes 后重新同步。你也可以先另存下面的备份。',
              'Return the original to PaperViz/Notes, then sync again. You can also export a backup below.',
            )}
          </p>
        )}
        {entry.state === 'conflict' && !approval && (
          <p>
            {t(
              '无法确认管理段。请保留一份带完整标记的原文件，再同步。',
              'The managed section could not be identified. Keep a single original with both markers and sync again.',
            )}
          </p>
        )}
        {approval && (
          <>
            <div className="pv-mirror-compare">
              <section>
                <h4>{t('外部改动', 'In the vault')}</h4>
                <pre>{remote || t('此处为空', 'Empty here')}</pre>
              </section>
              <section>
                <h4>{t('本机改动', 'In PaperViz')}</h4>
                <pre>{local || t('此处为空', 'Empty here')}</pre>
              </section>
            </div>
            <div className="row wrap">
              <Btn
                className="primary"
                disabled={busy}
                onClick={() =>
                  run('mirrorResolve', { paper, approval }, (result) => {
                    if (result.state !== 'synced') {
                      W(
                        t(
                          '内容再次变动，请关闭后重新核对。',
                          'Content changed again. Close and review the latest version.',
                        ),
                      )
                      return
                    }
                    close()
                  })
                }
              >
                {t('保留双方并继续', 'Keep both and resume')}
              </Btn>
              <Btn disabled={busy} onClick={close}>
                {t('暂不处理', 'Later')}
              </Btn>
            </div>
            {warning && <span role="alert">{warning}</span>}
          </>
        )}
        {entry.current && (
          <details className="pv-mirror-history" open={!approval}>
            <summary>{t('查看完整 Markdown', 'View full Markdown')}</summary>
            <pre>{entry.current}</pre>
            {approval && (
              <>
                <h4>{t('本机准备写入的内容', 'Proposed local content')}</h4>
                <pre>{entry.proposed}</pre>
              </>
            )}
          </details>
        )}
        {!!versions.length && (
          <details className="pv-mirror-history">
            <summary>
              <History size={15} /> {t('近期备份', 'Recent backups')} · {versions.length}
            </summary>
            {versions.map((version) => (
              <div className="row wrap" key={version.prior}>
                <span>{new Date(version.stamp).toLocaleString()}</span>
                <Btn
                  icon={FileDown}
                  onClick={() =>
                    run('mirrorVersion', { paper, prior: version.prior }, (text) =>
                      call('export', {
                        name: 'PaperViz-' + paper.slice(0, 12) + '-' + version.stamp + '.md',
                        text,
                      }),
                    )
                  }
                >
                  {t('另存副本', 'Save a copy')}
                </Btn>
              </div>
            ))}
          </details>
        )}
      </div>
    </Modal>
  )
}

function MirrorStatus({ busy, run }) {
  const { t, config: c } = useApp()
  const [report, R] = useState({ items: [] }),
    [entry, E] = useState(),
    [all, A] = useState(false)
  useEffect(() => {
    let active = true,
      timer
    const refresh = () =>
      call('connect.mirrorStatus')
        .then((v) => {
          if (active) R(v)
        })
        .catch(() => {})
    refresh()
    const off = window.pv.watch((event) => {
      if (!['mirror', 'mirrorStatus'].includes(event.type)) return
      clearTimeout(timer)
      timer = setTimeout(refresh, 150)
    })
    return () => {
      active = false
      clearTimeout(timer)
      off()
    }
  }, [c.vault])
  const rows = report.items
  const count = rows.filter((item) => item.state === 'synced').length
  return (
    <section className="pv-mirror-report">
      <div className="row wrap">
        <span>
          {t('已同步', 'Synced')} · {count} / {rows.length}
        </span>
        <span className="grow" />
        <Btn icon={RefreshCw} disabled={busy} onClick={() => run('mirrorSync', {}, R)}>
          {t('现在同步', 'Sync now')}
        </Btn>
      </div>
      {report.error && (
        <span role="alert" className="pa-caption">
          {report.error}
        </span>
      )}
      {!rows.length && !report.error && (
        <span className="pa-caption">
          {t(
            '写下第一条便笺或标注后，这里会显示对应的文件。',
            'After your first note or highlight, the file will appear here.',
          )}
        </span>
      )}
      {rows.slice(0, all ? rows.length : 4).map((item) => (
        <button
          className="pv-mirror-row"
          key={item.paper}
          disabled={busy || (!item.note && !item.duplicateTitle)}
          onClick={() => run('mirrorReview', { paper: item.paper }, E)}
        >
          <span>{item.duplicateTitle || item.note?.split('/').at(-1) || item.paper.slice(0, 12)}</span>
          <small>{label(item, t)}</small>
          <ChevronRight size={14} />
        </button>
      ))}
      {rows.length > 4 && (
        <Btn onClick={() => A(!all)}>{all ? t('收起', 'Show less') : t('查看全部', 'Show all')}</Btn>
      )}
      {entry && (
        <Review
          entry={entry}
          close={() => {
            E(null)
            call('connect.mirrorStatus').then(R)
          }}
          run={run}
          busy={busy}
        />
      )}
    </section>
  )
}
export function VaultSettings({ run, busy, check, disconnect }) {
  const { t, config: c } = useApp()
  const libraries = useLibraries()
  return (
    <div className="pv-vault">
      {!c.vault && (
        <p>
          {t(
            '选择已有的 Obsidian 库或普通 Markdown 文件夹。仅选择目录不会写入任何笔记。',
            'Choose an Obsidian vault or a Markdown folder. Selecting a folder does not write any notes.',
          )}
        </p>
      )}
      {c.vault && <VaultPath value={c.vault} />}
      <div className="row wrap">
        <VaultPicker busy={busy} libraries={libraries} choose={(data) => run('vault', data)} />
        {c.vault && (
          <>
            {check('vault')}
            {disconnect('vault')}
          </>
        )}
      </div>
      {c.vault && c.workspaceLayout && (
        <div className="row wrap">
          <Btn disabled={busy} icon={FolderOpen} onClick={() => run('workspaceReveal')}>
            {t('打开目录', 'Show folder')}
          </Btn>
          {libraries.vaults.includes(c.vault) ? (
            <Btn disabled={busy} onClick={() => run('obsidian', { note: 'PaperViz/Start.md' })}>
              {t('在 Obsidian 打开', 'Open in Obsidian')}
            </Btn>
          ) : (
            <span className="pa-caption">
              {t(
                '在 Obsidian 中可将此目录作为仓库打开。',
                'Use “Open folder as vault” in Obsidian for this folder.',
              )}
            </span>
          )}
        </div>
      )}
      {c.vault ? (
        <details>
          <summary>
            {c.workspaceLayout
              ? t('重新授权或调整目录结构', 'Renew access or adjust layout')
              : t('自动建库并同步所有论文', 'Set up a workspace for every paper')}
          </summary>
          <LibraryLinks mode="vault" disabled={busy} />
        </details>
      ) : (
        <LibraryLinks mode="vault" disabled={busy} />
      )}
      <MirrorPermission run={run} busy={busy} />
      {c.mirror && <MirrorStatus key={c.vault} run={run} busy={busy} />}
      {c.vault && (
        <details>
          <summary>{t('手动导出位置', 'Manual export destination')}</summary>
          <span className="pa-caption">
            {c.note || t('默认按论文新建，写入前可预览。', 'One note per paper. Review before writing.')}
          </span>
          <div className="row wrap">
            <Btn onClick={() => run('note')}>{t('选择笔记', 'Choose note')}</Btn>
            <Btn onClick={() => run('note', { clear: true })}>{t('按论文新建', 'Per paper')}</Btn>
          </div>
        </details>
      )}
    </div>
  )
}
