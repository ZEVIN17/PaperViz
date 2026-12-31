import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { Btn, Modal, useApp, call } from './ui'

import { editionLabels } from '../desktop/edition-labels.cjs'

const pageSize = 40
// Own this choice inside the dialog. It must never feed the desk's selection
// for Trash, nor inherit an unrelated desk search when opened from a folder.
export function AddToCollection({ folder, byId, close }) {
  const { t, refresh } = useApp()
  const [papers, load] = useState(),
    [error, fail] = useState(''),
    [attempt, retry] = useState(0)
  const [q, query] = useState(''),
    [selected, choose] = useState(new Set())
  const [review, inspect] = useState(false),
    [page, change] = useState(0),
    [busy, wait] = useState(false)
  const list = useRef()
  useEffect(() => {
    let current = true
    call('candidates', { id: folder.id })
      .then((items) => {
        if (current) load(items)
      })
      .catch((e) => {
        if (current) fail(e.message)
      })
    return () => {
      current = false
    }
  }, [folder.id, attempt])
  const labels = useMemo(() => editionLabels(papers || []), [papers])
  const matches = useMemo(() => {
    const term = q.trim().toLocaleLowerCase()
    return (papers || []).filter((p) =>
      review
        ? selected.has(p.id)
        : !term ||
          [p.title, p.author, p.subtitle, byId.get(p.folder)?.name]
            .join(' ')
            .toLocaleLowerCase()
            .includes(term),
    )
  }, [q, papers, selected, review, byId])
  const pages = Math.ceil(matches.length / pageSize)
  const shown = Math.min(page, Math.max(0, pages - 1))
  const items = matches.slice(shown * pageSize, (shown + 1) * pageSize)
  const outside = selected.size - items.filter((item) => selected.has(item.id)).length
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [shown, q, review])
  function toggle(id) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    if (!next.size) inspect(false)
    choose(next)
  }
  async function move() {
    if (busy || !selected.size) return
    // When a search or page change hides any chosen items, review the whole
    // selection before committing. An externally moved book aborts the group.
    if (outside && !review) {
      inspect(true)
      change(0)
      return
    }
    wait(true)
    try {
      const checked = papers.filter((p) => selected.has(p.id))
      await call('organize', {
        action: 'move',
        folder: folder.id,
        ids: checked.map((p) => p.id),
        origins: checked.map((p) => p.folder),
      })
      close()
      await refresh()
    } catch (e) {
      fail(e.message.replace(/^.*Error: /, ''))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={t('从集合添加', 'Add existing papers')} close={close}>
      <div className="collection-pick">
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <Btn
              onClick={() => {
                fail('')
                load(undefined)
                choose(new Set())
                inspect(false)
                retry((x) => x + 1)
              }}
            >
              {t('重新载入', 'Reload')}
            </Btn>
          </div>
        ) : !papers ? (
          <p role="status">{t('正在读取书库…', 'Loading library…')}</p>
        ) : !papers.length ? (
          <p>{t('全部论文都已归入本课题。', 'All papers are already in this collection.')}</p>
        ) : (
          <>
            <div className="row">
              {review ? (
                <Btn
                  icon={ArrowLeft}
                  onClick={() => {
                    inspect(false)
                    change(0)
                  }}
                >
                  {t('继续选择', 'Keep choosing')}
                </Btn>
              ) : (
                <label className="search grow">
                  <Search size={16} />
                  <input
                    type="search"
                    autoFocus
                    aria-label={t('搜索可移动的论文', 'Find papers to move')}
                    placeholder={t('搜标题、作者或课题', 'Title, author or collection')}
                    value={q}
                    onChange={(e) => {
                      query(e.target.value)
                      change(0)
                    }}
                  />
                </label>
              )}
              <small role="status">
                {review ? t('已选 ', 'Selected ') : t('找到 ', 'Found ')}
                {matches.length}
              </small>
            </div>
            <div className="scroll" ref={list}>
              {!items.length && <p>{t('未找到论文。', 'No matching papers.')}</p>}
              {items.map((p) => (
                <label className="result row" key={p.id}>
                  <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  <span className="grow">
                    <span>{labels.heading(p)}</span>
                    <small>
                      {[p.author, byId.get(p.folder)?.name || t('未归档', 'Unfiled')]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </label>
              ))}
            </div>
            {pages > 1 && (
              <div className="row collection-pages">
                <Btn
                  icon={ArrowLeft}
                  label={t('上一组', 'Previous group')}
                  disabled={shown === 0}
                  onClick={() => change(shown - 1)}
                />
                <span>
                  {shown + 1} / {pages}
                </span>
                <Btn
                  icon={ArrowRight}
                  label={t('下一组', 'Next group')}
                  disabled={shown + 1 >= pages}
                  onClick={() => change(shown + 1)}
                />
              </div>
            )}
            <footer>
              <p className="grow">
                {t(
                  '移出原课题，归入「' + folder.name + '」。',
                  'Move from current collections to “' + folder.name + '”.',
                )}
              </p>
              <Btn className="primary" disabled={busy || !selected.size} onClick={move}>
                {outside && !review ? t('核对所选', 'Review') : t('移动', 'Move')} · {selected.size}
              </Btn>
            </footer>
          </>
        )}
      </div>
    </Modal>
  )
}
