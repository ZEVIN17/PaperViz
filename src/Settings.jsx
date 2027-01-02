import versionLabel from '../desktop/version-label.cjs'
import { VaultSettings } from './Knowledge'
import { ZoteroSettings } from './zotero-settings'
import LibrarySettings from './LibrarySettings'
import { AgentStep } from './AgentSetup'
import { AgentSharing } from './AgentSharing'
import React, { useState, useEffect, useRef } from 'react'
import { Btn, Modal, Picker, Field, call, useApp, asURL } from './ui'
export default function Settings({ initial, close }) {
  const { config: c, C, settings, startSetup, pref, set, lang, t, lib, toast, refresh, open, openGuide } = useApp()
  const [tab, T] = useState(initial),
    [busy, B] = useState(false),
    [msg, M] = useState(''),
    [q, Q] = useState(''),
    [items, I] = useState([]),
    [collection, selectCollection] = useState(''),
    [searchPage, Page] = useState(),
    [parent, A] = useState(),
    [setup, U] = useState(),
    [desc, D] = useState(''),
    [image, G] = useState()
  const attachment = useRef()
  const tabs = {
    general: t('通用', 'General'),
    ai: t('模型服务', 'AI providers'),
    vault: 'Obsidian',
    zotero: 'Zotero',
    agent: 'CLI · MCP',
    help: t('帮助与反馈', 'Help & feedback'),
  }
  useEffect(() => {
    const status = () => call('connect.status').then(C)
    window.addEventListener('focus', status)
    return () => window.removeEventListener('focus', status)
  }, [])
  async function run(op, data = {}, then) {
    B(true)
    M('')
    try {
      let r = await call('connect.' + op, data)
      if (then) await then(r)
      else if (r && Object.hasOwn(r,'provider')) {
        C(r)
      }
      M(r?.detail || t('已完成', 'Done'))
    } catch (e) {
      M(e.message.replace(/^.*Error: /, ''))
    } finally {
      B(false)
    }
  }
  useEffect(() => {
    selectCollection(c.collection?.key || '')
    A(null)
    I([])
    Page(null)
  }, [c.collection?.key])
  function searchZotero(start = 0) {
    run('zotero', { q, start, collection }, (rows) => {
      A(null)
      I(rows)
      Page({ q, start, rows })
    })
  }
  const check = (provider) => (
    <Btn disabled={busy} onClick={() => run('test', { provider })}>
      {t('测试连接', 'Test')}
    </Btn>
  )
  const disconnect = (provider) => (
    <Btn onClick={() => run('disconnect', { provider })}>{t('断开', 'Disconnect')}</Btn>
  )
  const safe = desc.replace(
    /[\w.+-]+@[\w.-]+|(?:\/Users\/|\/home\/|[a-z]:\\Users\\)\S+|(?:sk-|Bearer |token[=: ]+)\S+/gi,
    '[…]',
  )
  return (
    <Modal wide title={t('设置', 'Settings')} close={close}>
      <div className="settings">
        <nav aria-label={t('设置分类', 'Settings categories')}>
          {Object.entries(tabs).map(([k, v]) => (
            <Btn
              key={k}
              active={k === tab}
              aria-current={k === tab ? 'page' : undefined}
              onClick={() => {
                T(k)
                M('')
              }}
            >
              {v}
            </Btn>
          ))}
        </nav>
        <div className="config scroll">
          <h3>{tabs[tab]}</h3>
          {tab === 'general' && (
            <>
              <div className="row wrap">
                <Picker
                  label={t('语言 · Language', 'Language')}
                  value={lang}
                  options={{ zh: '简体中文', en: 'English' }}
                  onChange={(lang) => set({ lang })}
                />
                <Picker
                  label={t('外观', 'Appearance')}
                  value={pref.theme || 'system'}
                  options={{
                    light: t('经典书房', 'Study'),
                    dark: t('数字暗房', 'Darkroom'),
                    system: t('跟随系统', 'System'),
                  }}
                  onChange={(theme) => set({ theme })}
                />
                <Picker
                  label={t('界面字号', 'Type size')}
                  value={pref.size || 15}
                  options={{ 14: '14 px', 15: '15 px', 17: '17 px', 19: '19 px' }}
                  onChange={(size) => set({ size })}
                />
              </div>
              {startSetup && (
                <div className="row wrap">
                  <Btn
                    onClick={() => {
                      close()
                      startSetup()
                    }}
                  >
                    {t('重新打开设置助手', 'Open setup assistant')}
                  </Btn>
                </div>
              )}
              <LibrarySettings
                status={M}
                reviewAccess={() => {
                  M('')
                  T('agent')
                  requestAnimationFrame(() => document.querySelector('.settings .agent-sharing select')?.focus())
                }}
              />
            </>
          )}
          {tab === 'ai' && <AgentStep />}
          {tab === 'vault' && <VaultSettings run={run} busy={busy} check={check} disconnect={disconnect} />}
          {tab === 'zotero' && (
            <ZoteroSettings busy={busy} clear={() => M('')}>
              {!c.collection && <p>
                {t(
                  '在 Zotero 高级设置中允许本机应用通信。',
                  'Allow local applications in Zotero’s Advanced settings.',
                )}
              </p>}
              {c.collection && <Picker
                label={t('Zotero 检索范围', 'Zotero search scope')}
                disabled={busy}
                value={collection}
                options={{ '': t('全部个人文库', 'Entire personal library'), [c.collection.key]: c.collection.name }}
                onChange={value => {selectCollection(value); A(null); I([]); Page(null)}}
              />}
              <Field
                title={t('题名或作者', 'Title or author')}
                value={q}
                onChange={(value) => {
                  Q(value)
                  A(null)
                  I([])
                  Page(null)
                }}
                disabled={busy}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing && !busy) searchZotero()
                }}
              />
              <div className="row wrap">
                <Btn disabled={busy} className="primary" onClick={() => searchZotero()}>
                  {t('检索条目', 'Find items')}
                </Btn>
                {check('zotero')}
                {parent && (
                  <Btn
                    disabled={busy}
                    onClick={() => {
                      A(null)
                      I(searchPage.rows)
                    }}
                  >
                    {t('返回结果', 'Back to results')}
                  </Btn>
                )}
              </div>
              {parent && <p>{parent.title}</p>}
              {searchPage && !items.length && (
                <p>
                  {parent
                    ? t('没有找到 PDF 附件。', 'No PDF attachments found.')
                    : collection && !q && !searchPage.start
                      ? t('集合中还没有条目。展开上方「已连接集合」可以添加本机论文题录。', 'This collection is empty. Expand Connected collection to add a local citation.')
                      : t('没有找到更多条目。', 'No more items found.')}
                </p>
              )}
              {items.map((x) => (
                <button
                  key={x.key}
                  className="result"
                  disabled={busy}
                  onClick={() =>
                    parent
                      ? run('attachment', { key: x.key, parent: parent.key, server: x.server }, open)
                      : run('attachments', { key: x.key, server: x.server }, (r) => {
                          I(r)
                          A(x)
                        })
                  }
                >
                  {parent ? 'PDF · ' : ''}
                  {x.title} ↗{!parent && x.author && <small>{x.author}</small>}
                </button>
              ))}
              {searchPage && !parent && (searchPage.start > 0 || items.length === 40) && (
                <div className="row wrap">
                  <Btn
                    disabled={busy || !searchPage.start}
                    onClick={() => searchZotero(searchPage.start - 40)}
                  >
                    {t('上一页', 'Previous')}
                  </Btn>
                  <span>{Math.floor(searchPage.start / 40) + 1}</span>
                  <Btn
                    disabled={busy || items.length < 40}
                    onClick={() => searchZotero(searchPage.start + 40)}
                  >
                    {t('下一页', 'Next')}
                  </Btn>
                </div>
              )}
            </ZoteroSettings>
          )}
          {tab === 'agent' && (
            <>
              <AgentSharing busy={busy} run={run}>
                {c.agent ? (
                  <>
                    {check('agent')}
                    {disconnect('agent')}
                    <Btn onClick={() => run('setup', {}, U)}>{t('查看配置', 'Show setup')}</Btn>
                  </>
                ) : (
                  <Btn disabled={busy} className="primary" onClick={() => run('save', { agent: true })}>
                    {t('启用本机接口', 'Enable local tools')}
                  </Btn>
                )}
              </AgentSharing>
              {c.agent && setup && (
                <>
                  <p>
                    {t(
                      '选择下方相应配置并复制到客户端。仅添加 PaperViz 条目，保留原有设置。',
                      'Select and copy the matching entry. Add only PaperViz and keep existing settings.',
                    )}
                  </p>
                  {[
                    ['Codex · TOML', setup.toml, 5],
                    ['MCP · JSON', setup.json, 7],
                    [t('CLI 路径', 'CLI path'), setup.cli, 2],
                    [t('Skill 目录', 'Skill folder'), setup.skill, 2],
                  ].map(([name, value, rows]) => (
                    <label key={name} className="field">
                      {name}
                      <textarea
                        readOnly
                        rows={rows}
                        value={value}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </label>
                  ))}
                </>
              )}
            </>
          )}
          {tab === 'help' && (
            <>
              <Btn className="secondary" onClick={openGuide}>{t('打开用户指南', 'Open user guide')}</Btn>
              <p>
                {t(
                  '⌘ / Ctrl + O 导入，F 查找，± 缩放。按住鼠标选择文字后，可标注、引用或提问。点右侧功能坞展开或收起工作区。图表预览不会改写进度。',
                  'Use ⌘ / Ctrl with O to open files, F to search and ± to zoom. Select text to mark, quote or ask. Dock tools open and close the workspace. Previews keep your place.',
                )}
              </p>
              <p>
                PaperViz {versionLabel(lib.version)} · {lib.platform} · {lib.papers.length} {t('篇论文', 'papers')} ·{' '}
                {t('本地存储，无遥测', 'Local storage, no telemetry')}
              </p>
              <Btn onClick={()=>settings('inbox')}>{t('消息中心与版本更新','Inbox and updates')}</Btn>
              <details><summary>{t('隐私与连接','Privacy and connections')}</summary>
                <p>{t('书库和备份保存在本机，未单独加密。模型、Zotero 和笔记同步各自授权，可在设置中断开。','Libraries and backups are local and unencrypted. Models, Zotero and note sync have separate permissions you can revoke in Settings.')}</p>
              </details>
              <h4>{t('导出反馈', 'Export feedback')}</h4>
              <textarea
                aria-label={t('反馈描述', 'Feedback description')}
                value={desc}
                onChange={(e) => D(e.target.value)}
                placeholder={t('发生了什么？', 'What happened?')}
              />
              <input
                aria-label={t('附上截图（可选）', 'Attach screenshot (optional)')}
                ref={attachment}
                type="file"
                accept="image/png,image/jpeg"
                onChange={async (e) => G(e.target.files[0] ? await asURL(e.target.files[0]) : null)}
              />
              <p>
                {t(
                  '预览脱敏结果。图片不会自动打码，请检查后手动分享。',
                  'Review redactions. Check the image for private details before sharing manually.',
                )}
              </p>
              <pre>{safe}</pre>
              {image && (
                <>
                  <img src={image} alt={t('待发送截图预览', 'Screenshot preview')} />
                  <Btn
                    onClick={() => {
                      G(null)
                      attachment.current.value = ''
                      attachment.current.focus()
                    }}
                  >
                    {t('移除截图', 'Remove screenshot')}
                  </Btn>
                </>
              )}
              <Btn
                className="primary"
                disabled={!safe}
                onClick={() =>
                  call('export', {
                    name: 'PaperViz-feedback.json',
                    text: JSON.stringify({
                      version: versionLabel(lib.version),
                      platform: lib.platform,
                      description: safe,
                      image,
                    }),
                  })
                }
              >
                {t('保存到本机', 'Save locally')}
              </Btn>
            </>
          )}
          <div role="status" className="status">
            {busy ? t('正在连接…', 'Connecting…') : msg || c.issue}
          </div>
        </div>
      </div>
    </Modal>
  )
}
