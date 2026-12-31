import React, { useEffect, useState } from 'react'
import { Btn, Modal, call, useApp } from './ui'
import { pendingRemoval } from './entries'
import './purge-review.css'

// Render a decision only for shared work or unsaved recovery copies. The
// normal one-paper path retains its usual single system confirmation.
export default function PurgeReview({ ids, close, commit }) {
  const { t, lib, toast, config } = useApp()
  const [review, show] = useState()
  const [erase, setErase] = useState(false)
  const [discard, setDiscard] = useState(false)
  useEffect(() => {
    let live = true
    const start = async () => {
      const [plan, copies] = await Promise.all([
        call('purgeReview', { ids }),
        pendingRemoval(lib.root, ids),
      ])
      if (!live) return
      if (plan.count || copies.count) return show({ ...plan, copies, drafts: copies.count })
      if (
        confirm(
          t(
            '永久删除所选 ' + ids.length + ' 篇的书库副本、便笺、对话和标注？外部原件不受影响。',
            'Permanently delete library copies, notes, chats and marks for ' +
              ids.length +
              ' selected? External originals are kept.',
          ),
        )
      )
        commit({ token: plan.token, action: 'delete' }, copies)
      else close()
    }
    start().catch((e) => {
      if (live) {
        close()
        toast(e)
      }
    })
    return () => {
      live = false
    }
  }, [ids])
  if (!review) return null
  const { count, items, drafts, token } = review
  const keep = count && !erase
  return (
    <Modal
      title={t(
        '永久删除 ' + ids.length + ' 篇论文？',
        'Permanently delete ' + ids.length + (ids.length === 1 ? ' paper?' : ' papers?'),
      )}
      close={close}
    >
      <div className="purge-review">
        <p>
          {t(
            '将移除所选论文的书库副本、对话、标注和独立便笺。外部文件保留。',
            'This removes local PDFs, conversations, marks and unlinked notes. External files stay in place.',
          )}
        </p>
        {!!count && (
          <>
            <strong>
              {t('还有 ' + count + ' 条便笺关联到其他论文', 'Notes shared with other papers · ' + count)}
            </strong>
            <p>
              {t(
                '默认将便笺和修订历史移到下列论文。已删除原文的链接将无法打开。',
                'Keep the notes and revisions under the papers below. Links to deleted PDFs will stop working.',
              )}
            </p>
            <ul className="scroll" tabIndex={0} aria-label={t('关联便笺去向', 'Linked note destinations')}>
              {items.map((m) => (
                <li key={m.from + '/' + m.id}>
                  <b>
                    {m.title || t('阅读便笺', 'Reading notes')}
                    {m.deleted
                      ? t(' · 已删除', ' · Deleted')
                      : m.archived
                        ? t(' · 已归档', ' · Archived')
                        : ''}
                  </b>
                  <span>
                    → {m.destination || t('未命名论文', 'Untitled paper')}
                    {m.trashed ? t('（在回收站中）', ' (in Trash)') : ''}
                  </span>
                </li>
              ))}
              {items.length < count && (
                <li>
                  {t(
                    '另有 ' + (count - items.length) + ' 条关联便笺',
                    count - items.length + ' more linked notes',
                  )}
                </li>
              )}
            </ul>
            {config.mirror && keep && (
              <p>
                {t(
                  '开启自动同步后，新归属下的笔记也会同步至 Obsidian。',
                  'Your Obsidian sync also applies to the new locations.',
                )}
              </p>
            )}
            <label>
              <input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} />
              {t(
                '同时永久删除这些关联便笺及其修订',
                'Also permanently delete these linked notes and revisions',
              )}
            </label>
          </>
        )}
        {!!drafts && (
          <>
            <p>
              {t(
                '有 ' + drafts + ' 份尚未写入书库的恢复副本。可以取消删除，恢复论文后另存或导出。',
                'Unsaved recovery copies · ' +
                  drafts +
                  '. Cancel and restore the papers to save or export them.',
              )}
            </p>
            <label>
              <input type="checkbox" checked={discard} onChange={(e) => setDiscard(e.target.checked)} />
              {t('放弃这些未保存的副本', 'Discard the unsaved copies')}
            </label>
          </>
        )}
        <footer>
          <Btn autoFocus onClick={close}>
            {t('取消', 'Cancel')}
          </Btn>
          <Btn
            className="danger"
            disabled={!!drafts && !discard}
            onClick={() => commit({ token, action: keep ? 'move' : 'delete' }, review.copies)}
          >
            {keep
              ? t('保留便笺并删除论文', 'Keep notes and delete papers')
              : t('确认永久删除', 'Delete permanently')}
          </Btn>
        </footer>
      </div>
    </Modal>
  )
}
