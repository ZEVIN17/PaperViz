import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, History } from 'lucide-react'
import { Btn, Modal, useApp } from './ui'
import { cleanText, text } from './entries'
import { sliceText } from '../desktop/slice-text.cjs'

// Opening a revision must not mutate an editor. Cleaning/rendering large
// HTML (including inline images) is deferred until a revision is selected.
export function Revisions({ entries, note, close, sanitize, restore }) {
  const { t } = useApp()
  const [selection, select] = useState()
  const [busy, saving] = useState(false)
  const preview = useRef()
  const last = useRef()
  const item = selection?.item
  const rows = entries.filter((r) => r.noteId === note.id)
  useLayoutEffect(() => {
    if (item) preview.current.focus({ preventScroll: true })
    else if (last.current) last.current.focus({ preventScroll: true })
  }, [item])
  function inspect(r, button) {
    last.current = button
    const html = sanitize(r.html)
    const temp = document.createElement('template')
    temp.innerHTML = html
    for (const el of temp.content.querySelectorAll('[contenteditable], [href], [style]')) {
      el.removeAttribute('contenteditable')
      el.removeAttribute('href')
      // The preview is read-only. Inline styles from imported notes must not
      // obscure the current version warning or restore controls.
      el.removeAttribute('style')
    }
    select({ item: r, stamp: note.stamp, html, view: temp.innerHTML })
  }
  const changed = selection && selection.stamp !== note.stamp && !busy
  return (
    <Modal
      title={t('修订历史', 'Revisions')}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="pv-revisions" hidden={!!item}>
        {rows.length ? (
          <small>{t('选择一个版本查看全文。', 'Choose a version to preview.')}</small>
        ) : (
          <p>{t('暂无修订', 'No revisions yet')}</p>
        )}
        {rows.map((r) => {
          const plain = cleanText(r.html)
          return (
            <button key={r.id} className="result" onClick={(e) => inspect(r, e.currentTarget)}>
              <small>{new Date(r.time).toLocaleString()}</small>
              {text(r.title) && <strong>{text(r.title)}</strong>}
              <span>
                {sliceText(plain, 0, 104) + (plain.length > 104 ? '…' : '') ||
                  t('查看此版本', 'Preview this version')}
              </span>
            </button>
          )
        })}
      </div>
      {item && (
        <>
          <div className="row wrap">
            <Btn icon={ChevronLeft} disabled={busy} onClick={() => select(null)}>
              {t('返回修订列表', 'Back to revisions')}
            </Btn>
            <small>{new Date(item.time).toLocaleString()}</small>
          </div>
          <div
            className="preview revision-preview"
            role="region"
            aria-label={t('版本预览', 'Version preview')}
            tabIndex={0}
            ref={preview}
          >
            {text(item.title) && <h3>{text(item.title)}</h3>}
            <div dangerouslySetInnerHTML={{ __html: selection.view }} />
          </div>
          <small role="status">
            {changed
              ? t('当前便笺已变化，请重新选择版本。', 'The current note changed. Choose the version again.')
              : t(
                  '恢复会替换标题和正文，当前版本将保留在修订历史中。',
                  'Restoring replaces the title and contents. The current version stays in Revisions.',
                )}
          </small>
          <footer>
            <Btn disabled={busy} onClick={close}>
              {t('取消', 'Cancel')}
            </Btn>
            <Btn
              className="primary"
              icon={History}
              disabled={busy || changed}
              onClick={async () => {
                saving(true)
                try {
                  await restore(selection)
                } finally {
                  saving(false)
                }
              }}
            >
              {t('恢复此版本', 'Restore this version')}
            </Btn>
          </footer>
        </>
      )}
    </Modal>
  )
}
