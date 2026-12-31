import React, { useEffect, useState } from 'react'
import { Btn, call, useApp } from './ui'
import { allFailed, watchFailures, recoveryScope, text } from './entries'
import { recoveryContent } from './emergency-export'
import LibraryCopy from './LibraryCopy'
import './library-settings.css'

function EmergencyCopies({ reviews }) {
  const { t } = useApp()
  const [message, notify] = useState('')
  useEffect(() => notify(''), [reviews])
  if (!reviews?.length) return null
  async function save() {
    notify('')
    try {
      const name = 'PaperViz-unsaved-' + new Date().toISOString().slice(0, 10) + '.json'
      if (await call('export', { name, text: recoveryContent(reviews) }))
        notify(t('内容副本已导出。未改变书库。', 'Content exported. Your library is unchanged.'))
    } catch (e) {
      notify(e.message.replace(/^.*Error: /, ''))
    }
  }
  return (
    <section className="emergency-copies" aria-label={t('恢复副本', 'Recovery copies')}>
      <strong>
        {t('未保存的内容', 'Unsaved changes')} · {reviews.length}
      </strong>
      <p>
        {reviews.some((r) => r.volatile)
          ? t(
              '有内容仅在内存中。退出或重新载入会丢失这些修改。',
              'Some changes exist only in memory and will be lost on quit or reload.',
            )
          : t(
              '这些副本只在本机，书库备份不包括它们。',
              'These copies are local to this device and excluded from library backups.',
            )}
      </p>
      <details>
        <summary>{t('查看并导出', 'Review and export')}</summary>
        <ul className="scroll">
          {reviews.map(({ row, kind, volatile }, i) => (
            <li key={i}>
              <b>{kind === 'note' ? t('便笺', 'Note') : t('对话', 'Chat')}</b>
              <span>
                {text(row.title) || row.owner.slice(0, 12)}
                {volatile ? t(' · 仅内存', ' · Memory only') : ''}
              </span>
            </li>
          ))}
        </ul>
        <p>
          {t(
            '在原论文的「未保存」中可另存恢复副本。也可以导出全部内容为 JSON，供手动找回。文件可能含未发送的文字、引文和图片，请妥善保存。',
            'Use Unsaved in the original paper to save a recovery copy. You can also export all content as JSON for manual recovery. Store it privately. It may include unsent text, quotations and images.',
          )}
        </p>
        <Btn onClick={save}>{t('导出未保存内容', 'Export unsaved content')}</Btn>
        <span role="status">{message}</span>
      </details>
    </section>
  )
}

export default function LibrarySettings({ status, reviewAccess }) {
  const { t, lib, config } = useApp()
  const [reviews, setReviews] = useState()
  useEffect(() => {
    let active = true,
      unsubscribe
    recoveryScope(lib.root).then((scope) => {
      if (!active) return
      const refresh = () => setReviews(allFailed(scope))
      unsubscribe = watchFailures((changed) => {
        if (changed === scope) refresh()
      })
      refresh()
    })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [lib.root])
  async function restart(op) {
    const rows = allFailed(await recoveryScope(lib.root))
    // Memory-only changes are guarded by Electron at the actual unload,
    // including when a new failure arrives while the chooser is open.
    if (
      rows.length &&
      !rows.some((r) => r.volatile) &&
      op !== 'restore' &&
      !confirm(
        t(
          '未保存的副本仍在原书库位置。可以先取消，另存或导出。仍要继续吗？',
          'Your unsaved copies will stay at the old library location. Cancel to save or export first. Continue?',
        ),
      )
    )
      return null
    try {
      return await call(op)
    } catch (error) {
      status(error.message.replace(/^.*Error: /, ''))
      return null
    }
  }
  async function backup() {
    if (await call('backup').catch((e) => {
      status(e.message.replace(/^.*Error: /, ''))
      return false
    }))
      status(
        reviews?.length
          ? t('书库备份完成。请另存未保存的内容。', 'Library backed up. Save unsaved changes separately.')
          : t('备份完成', 'Backup saved'),
      )
  }
  return (
    <>
      <EmergencyCopies reviews={reviews} />
      <h4>{t('本地书库', 'Local library')}</h4>
      <p>{lib.root}</p>
      <p>
        {t(
          '复制时请选择父目录。打开已有书库时，请直接选择含有 library.sqlite 的目录。切换后应用重启，原目录保留。',
          'To copy, choose a parent folder. To open an existing library, choose the folder containing library.sqlite. PaperViz restarts and keeps the old folder.',
        )}
      </p>
      {config.agentScope === 'library' && (
        <div className="library-access" role="note">
          <p>
            {config.agent
              ? t(
                  'CLI 和 MCP 的「全库题录」权限会沿用到新书库。换库前可改为「仅分享选段」或断开接口。',
                  'CLI and MCP tools will retain access to library metadata after the switch. You can limit access to shared passages or disconnect first.',
                )
              : t(
                  '已选择「全库题录」。换库后启用 CLI 或 MCP 接口时，这项权限将适用于新书库。',
                  'Library metadata is selected. If you enable CLI or MCP tools after switching, that access will apply to the new library.',
                )}
          </p>
          <Btn onClick={reviewAccess}>{t('查看工具权限', 'Review tool access')}</Btn>
        </div>
      )}
      <div className="row wrap">
        <Btn className="secondary" onClick={() => call('reveal')}>
          {t('打开目录', 'Show files')}
        </Btn>
        <Btn onClick={() => restart('library.open')}>{t('打开已有书库…', 'Open existing library…')}</Btn>
        {lib.atDefaultLibrary === false && (
          <Btn onClick={() => restart('library.default')}>
            {t('切回默认书库', 'Return to default library')}
          </Btn>
        )}
        <Btn onClick={() => restart('location')}>
          {t('选择父目录并重启', 'Choose parent folder & restart')}
        </Btn>
      </div>
      <h4>{t('迁移和恢复', 'Move or recover')}</h4>
      <p>
        {t(
          '备份包含原文、标注、译文、对话和便笺，不含密钥。请将文件保存在安全的位置。重复版本会跳过。',
          'Includes PDFs, notes, translations, annotations and conversations. Keys are excluded. Store privately. Existing versions are skipped.',
        )}
      </p>
      <div className="row wrap">
        <Btn className="primary" onClick={backup}>
          {t('备份书库', 'Back up')}
        </Btn>
        <Btn
          onClick={async () => {
            const result = await restart('restore')
            if (!result) return
            const { imported, combined, skipped } = result
            const lines = [t('恢复篇数 ', 'Papers restored · ') + imported]
            if (combined)
              lines.push(
                t(
                  '已将另 ' + combined + ' 条旧站记录的便笺、会话和标注合入同一原件。',
                  'Grouped ' +
                    combined +
                    ' additional web records with their PDFs, including notes, chats and marks.',
                ),
              )
            if (skipped)
              lines.push(
                t(
                  '书库已有 ' +
                    skipped +
                    ' 条，连同其备份笔记一起跳过。若需查看这些笔记，请选择「恢复为独立书库」。',
                  'Skipped ' +
                    skipped +
                    ' existing records and their backup notes. Use “Restore as separate library” to inspect those notes.',
                ),
              )
            alert(lines.join('\n'))
            location.reload()
          }}
        >
          {t('恢复或导入旧站 JSON', 'Restore or import web JSON')}
        </Btn>
      </div>
      <LibraryCopy />
      <details className="restore-separate">
        <summary>{t('恢复为独立书库', 'Restore as separate library')}</summary>
        <p>
          {t(
            '想找回同一篇论文过去的笔记？选择备份文件和存放位置。应用将在新建的 PaperViz Restored 文件夹中恢复并重启，当前书库保持不变。',
            'To see older notes on the same PDF, choose a backup and a destination. PaperViz creates a new PaperViz Restored folder and restarts there. Your current library is unchanged.',
          )}
        </p>
        <Btn onClick={() => restart('library.recover')}>
          {t('选择备份并恢复…', 'Choose backup and restore…')}
        </Btn>
      </details>
    </>
  )
}
