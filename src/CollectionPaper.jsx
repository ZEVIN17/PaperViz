import React, { useState, useRef, useEffect } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Btn, Picker, Field, call, useApp, uid } from './ui'

export default function CollectionPaper({ collection, disabled }) {
  const { lib, t, refresh } = useApp()
  const [paper, select] = useState('')
  const [key, secret] = useState('')
  const [busy, wait] = useState(false)
  const [notice, show] = useState('')
  const active = useRef()
  const options = (lib.papers || []).filter(
    (row) => !row.deleted && !row.metadata?.guide && !row.metadata?.zotero && !row.metadata?.zoteroCitation,
  )
  const picked = options.find((item) => item.id === paper)
  const online = !collection.server
  function cancel() {
    if (active.current) call('connect.collectionCancel', { ticket: active.current }).catch(() => {})
  }
  useEffect(() => () => cancel(), [])
  async function add() {
    if (busy || disabled || !picked) return
    active.current = uid()
    wait(true)
    show('')
    secret('')
    try {
      const result = await call('connect.collectionAdd', {
        allow: true,
        collection: collection.key,
        paper,
        title: picked.title,
        author: picked.author,
        ticket: active.current,
        ...(online && { webKey: key.trim() }),
      })
      await refresh()
      select('')
      show(
        result.web
          ? t('已核实网页题录。请在 Zotero 中同步。', 'Verified online. Sync Zotero to see your citation.')
          : t('题录已关联，打开集合即可查看。', 'Citation linked. Open the collection to see it.'),
      )
    } catch (error) {
      const parts = String(error.message)
        .replace(/^.*Error: /, '')
        .split(' · ')
      show(parts.length === 2 ? t(...parts) : parts.join(' · '))
    } finally {
      active.current = null
      wait(false)
    }
  }
  return (
    <div className="ll-paper">
      <span>
        {t(
          '新集合开始时为空。连接不会移动已有文献或自动上传论文。',
          'New collections start empty. Connecting leaves all references in place. No papers are uploaded automatically.',
        )}
      </span>
      {options.length > 0 && (
        <Picker
          disabled={busy || disabled}
          label={t('添加本机论文', 'Add a local paper')}
          value={paper}
          onChange={(id) => {
            select(id)
            show('')
            secret('')
          }}
          options={Object.fromEntries([
            ['', t('选择本机论文以添加题录…', 'Choose a local paper to add a citation…')],
            ...options.map((p) => [p.id, (p.title || p.id) + ' · ' + p.id.slice(0, 8)]),
          ])}
        />
      )}
      {picked && (
        <>
          <strong>
            {picked.title}
            {picked.author ? ' · ' + picked.author : ''}
          </strong>
          <span>
            {t(
              '仅添加题名、作者、论文标识标签和 PaperViz 回链，按「文档」保存。不会上传 PDF、笔记或对话。',
              'Adds a Document with title, author, paper ID tag and a PaperViz link. PDFs, notes and chats stay local.',
            )}
          </span>
          {online && (
            <>
              <span>
                {t(
                  '通过 api.zotero.org 添加到本机登录的同一账户。密钥仅本次使用，需个人文库读写权限。',
                  'Uses api.zotero.org for the same account as your desktop. The personal library read/write key is used only for this request.',
                )}
              </span>
              <Field
                title={t('个人文库密钥', 'Personal library key')}
                value={key}
                onChange={secret}
                type="password"
                autoComplete="off"
                maxLength={64}
                disabled={busy}
              />
              <Btn
                disabled={busy}
                icon={ArrowUpRight}
                onClick={() =>
                  call('connect.install', { provider: 'zoteroKeys' }).catch((e) => show(e.message))
                }
              >
                {t('管理 Zotero 密钥', 'Manage Zotero keys')}
              </Btn>
            </>
          )}
          <div className="row wrap">
            <Btn className="secondary" onClick={add} disabled={busy || disabled || (online && !key.trim())}>
              {t('确认添加题录', 'Add citation')}
            </Btn>
            {busy && <Btn onClick={cancel}>{t('取消', 'Cancel')}</Btn>}
          </div>
        </>
      )}
      {(busy || notice) && (
        <span role="status">
          {busy ? t('正在核对并请求授权…', 'Checking and requesting access…') : notice}
        </span>
      )}
    </div>
  )
}
