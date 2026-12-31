import React, { useEffect, useState } from 'react'
import { useApp, call, Btn, Modal } from './ui'

// Explicitly requested snapshot. Markdown stays inert, including remote
// images and application links. Never feed this text to the editor or AI.
export function VaultAdditions({ target, close }) {
  const { t, settings, toast } = useApp()
  const [result, set] = useState()
  useEffect(() => {
    let live = true
    call('connect.mirrorAdditions', target).then(
      (entry) => {
        if (live) set(entry?.paper === target.paper && entry.note === target.note ? entry : null)
      },
      () => {
        if (live) set(null)
      },
    )
    return () => {
      live = false
    }
  }, [target])
  return (
    <Modal title={t('知识库里的补充', 'From your vault')} close={close}>
      <small className="pa-wordage">{target.note.split('/').at(-1)}</small>
      {result === undefined ? (
        <p role="status">{t('正在读取…', 'Reading…')}</p>
      ) : result ? (
        <>
          <p>
            {t(
              '下方是打开时保存在管理段之后的文字。此处只读，其他改动请在知识库中查看。',
              'Read-only snapshot of the text after the managed section. See the vault for other edits.',
            )}
          </p>
          <pre dir="auto" tabIndex={0}>
            {result.text || t('文末没有补充。', 'No text at the end.')}
          </pre>
          {result.shortened && <p>{t('内容较长，只显示开头。', 'Only the beginning is shown.')}</p>}
        </>
      ) : (
        <p role="alert">
          {t('文件或连接已变化，请核对同步状态。', 'The file or connection changed. Review sync status.')}
        </p>
      )}
      <footer>
        {result && (
          <Btn onClick={() => call('connect.obsidian', { note: target.note }).catch(toast)}>
            {t('在 Obsidian 打开', 'Open in Obsidian')}
          </Btn>
        )}
        {result === null && (
          <Btn
            onClick={() => {
              close()
              settings('vault')
            }}
          >
            {t('查看同步状态', 'Review sync')}
          </Btn>
        )}
        <Btn className="primary" onClick={close}>
          {t('回到便笺', 'Back to note')}
        </Btn>
      </footer>
    </Modal>
  )
}
