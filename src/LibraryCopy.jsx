import React, { useEffect, useState } from 'react'
import { Btn, call, useApp } from './ui'

export default function LibraryCopy() {
  const { t, toast } = useApp()
  const [job, update] = useState({ state: 'idle' })
  const [choosing, choose] = useState(false)
  useEffect(() => {
    let current = true
    const unwatch = window.pv.watch((event) => {
      if (event.type !== 'library-copy') return
      current = false
      update(event)
    })
    call('library.copyStatus')
      .then((state) => {
        if (current) update(state)
      })
      .catch(toast)
    return () => {
      current = false
      unwatch()
    }
  }, [])
  const stopping = job.state === 'stopping'
  const busy = stopping || job.state === 'running'
  const complete = job.state === 'complete'
  async function run() {
    choose(true)
    try {
      const result = await call('library.copy')
      if (result?.state === 'complete') toast(t('已保存书库副本', 'Library copy saved'))
    } catch (e) {
      toast(e)
    } finally {
      choose(false)
    }
  }
  return (
    <details className="library-copy">
      <summary>
        {t('大书库备份 · 保存独立副本', 'Large libraries · Save a separate copy')}
        {busy && <small> · {t('复制中', 'Copying')}</small>}
      </summary>
      <p>
        {t(
          '在所选位置新建文件夹，逐篇核验 PDF。只包含开始时已保存的内容，含回收站，不含连接授权。副本未加密，请妥善保管。',
          'Creates a folder and verifies each PDF. Includes saved work at the start and items in Trash. Connection permissions are excluded. Keep this unencrypted copy private.',
        )}
      </p>
      <div className="row wrap">
        {busy ? (
          <Btn disabled={stopping} onClick={() => call('library.cancelCopy').catch(toast)}>
            {stopping ? t('正在取消…', 'Cancelling…') : t('取消复制', 'Cancel copy')}
          </Btn>
        ) : (
          <Btn className="secondary" disabled={choosing} onClick={run}>
            {t('选择存放位置…', 'Choose a destination…')}
          </Btn>
        )}
        <small role="status">
          {busy &&
            (job.total == null
              ? t('正在准备书库…', 'Preparing library…')
              : t('核验原件 ', 'Verifying PDFs ') + job.done + ' / ' + job.total)}
          {job.state === 'cancelled' && t('已取消复制', 'Copy cancelled')}
          {complete && t('已核验 ', 'Verified ') + job.done + t(' 篇', ' papers')}
        </small>
      </div>
      {job.state === 'failed' && <p role="alert">{job.message}</p>}
      {complete && (
        <p>
          <span>{job.target}</span>
          <br />
          {t(
            '当前书库保持不变。换机时，使用「打开已有书库」选择副本文件夹。',
            'Your current library is unchanged. On another device, choose this folder under Open existing library.',
          )}
        </p>
      )}
    </details>
  )
}
