import React, { useEffect, useState } from 'react'
import { Btn, Picker, call, useApp } from './ui'
import './agent-sharing.css'

export function AgentSharing({ run, busy, children }) {
  const { config, t, toast } = useApp()
  const scope = config.agentScope
  const [item, show] = useState()
  const [revision, refresh] = useState(0)
  useEffect(() => {
    let current = true
    call('connect.selectionStatus').then((data) => {
      if (current) show(data)
    }, toast)
    return () => {
      current = false
    }
  }, [config.agent, revision])

  async function update(op, data) {
    await run(op, data)
    refresh((n) => n + 1)
  }
  const label = t('工具权限', 'Tool access')
  if (!['selection', 'library'].includes(scope))
    return <p role="status">{t('正在核对工具权限…', 'Checking tool access…')}</p>
  return (
    <section className="agent-sharing">
      <div className="row wrap">
        <label>
          {label}
          <Picker
            label={label}
            value={scope}
            disabled={busy}
            onChange={(agentScope) => run('save', { agentScope })}
            options={{
              selection: t('仅分享选段', 'Only shared passage'),
              library: t('全库题录', 'Library metadata'),
            }}
          />
        </label>
      </div>
      <p>
        {scope === 'selection'
          ? t(
              '仅可查询选段所属论文的题录、核对选段、打开该页或提交该篇草稿。撤回后这些权限随即停止。',
              'Tools can find this paper’s metadata, verify the shared passage, open its page and propose drafts for this paper. Clearing the passage stops access.',
            )
          : t(
              '允许查询全库题录、核对任一已索引页的引文、打开该页或提交草稿。撤回选段后这些权限依然有效。',
              'Tools can search all titles and authors, check quotes on any indexed page, open it and propose drafts. These permissions remain after clearing a passage.',
            )}
      </p>
      <p className="agent-caution">
        {t(
          '本机能读取会话文件的程序均可使用这些权限。外部工具可能把内容发往云端。',
          'Any local program that can read the session file has this access. External tools may send content online.',
        )}
      </p>
      <div className="row wrap">{children}</div>
      {item ? (
        <div className="agent-passage">
          <div className="row wrap">
            <strong>
              {config.agent ? t('已分享', 'Shared') : t('启用后分享', 'Ready to share')}
              {' · p. '}
              {item.page}
            </strong>
            <span className="grow" />
            <Btn disabled={busy} onClick={() => update('clearSelection')}>
              {t('撤销选区分享', 'Clear selection')}
            </Btn>
          </div>
          <div className="agent-title" title={item.title}>
            {item.title}
          </div>
          <div
            className="agent-excerpt scroll"
            key={item.id}
            role="region"
            aria-label={t('选段预览', 'Passage preview')}
            tabIndex={0}
          >
            {item.canContext && (
              <span>
                {item.clipped?.before && '…'}
                {item.before}
              </span>
            )}
            <mark>{item.text}</mark>
            {item.canContext && (
              <span>
                {item.after}
                {item.clipped?.after && '…'}
              </span>
            )}
          </div>
          <div className="row wrap">
            <small className="grow">
              {item.context
                ? t('已含灰色邻文。退出应用时清除。', 'Includes surrounding text until quit.')
                : item.canContext
                  ? t('仅高亮选段，退出应用时清除。', 'Highlighted text only, until quit.')
                  : t('仅高亮选段。没有可确认的邻文。', 'Passage only. No unambiguous context.')}
            </small>
            {item.canContext && (
              <Btn
                disabled={busy}
                active={item.context}
                onClick={() => update('shareContext', { id: item.id, enabled: !item.context })}
              >
                {item.context
                  ? t('停止分享邻文', 'Stop sharing context')
                  : t('同时分享邻文', 'Share surrounding text')}
              </Btn>
            )}
          </div>
        </div>
      ) : (
        item === null && (
          <small>
            {t(
              '尚未分享原文。在阅读器中选中单页文字，再点分享。',
              'No shared passage. Select text on one page and choose Share in the reader.',
            )}
          </small>
        )
      )}
    </section>
  )
}
