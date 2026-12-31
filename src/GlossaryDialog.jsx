import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { call, Btn, Modal, useApp } from './ui'
import { appendTerms, suggestions } from './glossary'
import './glossary.css'

export function GlossaryDialog({ glossary, save, close }) {
  const { t } = useApp()
  const [rows, Rows] = useState()
  const [query, Query] = useState('')
  const [limit, Limit] = useState(24)
  const [chosen, Choose] = useState(new Map())
  const [review, Review] = useState(false)
  const [saving, Saving] = useState(false)
  const [error, ErrorText] = useState('')
  const search = useRef(),
    list = useRef(),
    origin = useRef(0)
  const writing = useRef(false)
  useEffect(() => {
    let cancelled = false
    call('lens.terms')
      .then((stars) => {
        if (!cancelled) Rows(suggestions(stars, glossary))
      })
      .catch(() => {
        if (!cancelled)
          ErrorText(t('无法读取收藏。请关闭后重试。', 'Could not load saved terms. Close and try again.'))
      })
    return () => {
      cancelled = true
    }
  }, [glossary])

  useLayoutEffect(() => {
    if (review) list.current.querySelector('input')?.focus({ preventScroll: true })
    else {
      search.current?.focus({ preventScroll: true })
      list.current.scrollTop = origin.current
    }
  }, [review])

  const filtered = rows?.filter((row) => row.search.includes(query.trim().toLowerCase()))
  const nextText = review && appendTerms(glossary, chosen.values())

  function toggle(row) {
    const next = new Map(chosen)
    if (next.has(row.key)) next.delete(row.key)
    else next.set(row.key, row)
    Choose(next)
  }
  async function apply() {
    if (writing.current || !nextText) return
    writing.current = true
    Saving(true)
    ErrorText('')
    try {
      await save(nextText, chosen.size)
      close()
    } catch {
      writing.current = false
      Saving(false)
      ErrorText(
        t(
          '未能保存。请复制需要的译法，重新打开这篇论文后再试。',
          'Could not save. Copy your edits, then reopen this paper and try again.',
        ),
      )
    }
  }
  return (
    <Modal
      title={review ? t('确认本篇译法', 'Review translations') : t('从收藏添加术语', 'Add saved terms')}
      close={() => {
        if (!writing.current) close()
      }}
    >
      <div className="pv-terms">
        {review ? (
          <>
            <small>
              {t(
                '只追加下列词条。下次翻译会将术语表一并发给所选服务，已有译文保持不变。',
                'Only these entries will be appended. Your next translation shares this glossary with your provider. Existing translations stay unchanged.',
              )}
            </small>
            <div key="drafts" className="pv-terms-list scroll" ref={list}>
              {Array.from(chosen.values(), (row) => (
                <label className="pv-term-draft" key={row.key}>
                  <b>{row.text}</b>
                  <small title={row.title}>{row.title}</small>
                  <input
                    aria-label={t('译法 · ', 'Translation · ') + row.text}
                    placeholder={t('填写本篇使用的译法', 'Enter a translation for this paper')}
                    value={row.answer}
                    disabled={saving}
                    maxLength={160}
                    onChange={(e) =>
                      Choose(new Map(chosen).set(row.key, { ...row, answer: e.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          </>
        ) : (
          <>
            <input
              ref={search}
              type="search"
              aria-label={t('搜索收藏', 'Search saved entries')}
              placeholder={t('搜索原词、释义或论文标题', 'Search terms, definitions or papers')}
              value={query}
              onChange={(e) => {
                Query(e.target.value)
                Limit(24)
                list.current.scrollTop = 0
              }}
            />
            <div key="choices" className="pv-terms-list scroll" ref={list}>
              {!error && !filtered?.length && (
                <p>
                  {!rows
                    ? t('正在读取收藏…', 'Loading saved terms…')
                    : !rows.length
                      ? t(
                          '在「词句」中收藏单词或短语后，就可以在这里选用。',
                          'Save a word or phrase in Words to use it here.',
                        )
                      : t('没有匹配的收藏。', 'No matching terms.')}
                </p>
              )}
              {filtered?.slice(0, limit).map((row) => {
                const selected = chosen.get(row.key)
                const picked = selected?.index === row.index
                const blocked = row.used || (!!selected && !picked)
                return (
                  <label className="pv-term-choice" key={row.index} data-blocked={blocked}>
                    <input
                      type="checkbox"
                      disabled={blocked}
                      checked={picked}
                      onChange={() => toggle(row)}
                    />
                    <span>
                      <b>{row.text}</b>
                      <small title={row.title}>{row.title}</small>
                    </span>
                    <span>
                      {row.used
                        ? t('已在本篇', 'Already added')
                        : blocked
                          ? t('已选其他译法', 'Another entry selected')
                          : (selected?.answer ?? row.answer) || t('待填写', 'Enter later')}
                    </span>
                  </label>
                )
              })}
              {filtered?.length > limit && (
                <Btn onClick={() => Limit(limit + 24)}>{t('显示更多', 'Show more')}</Btn>
              )}
            </div>
            {rows?.length > 0 && (
              <small>
                {t(
                  '从最近 500 条收藏中选择，同一个词只选一种译法。下一步可编辑。',
                  'Choose one entry per term from your latest 500 saves. Edit translations in the next step.',
                )}
              </small>
            )}
          </>
        )}
        {error && <small role="alert">{error}</small>}
        <div className="row">
          {review ? (
            <>
              <Btn disabled={saving} onClick={() => Review(false)}>
                {t('返回选择', 'Back')}
              </Btn>
              <span className="grow" />
              {!nextText && (
                <small role="status">{t('请填写所有译法', 'Complete every translation')}</small>
              )}
              <Btn className="primary" disabled={saving || !nextText} onClick={apply}>
                {t('加入本篇术语表', 'Add to this glossary')}
              </Btn>
            </>
          ) : (
            <>
              <Btn onClick={close}>{t('取消', 'Cancel')}</Btn>
              <span className="grow" />
              <Btn
                className="primary"
                disabled={!chosen.size}
                onClick={() => {
                  origin.current = list.current.scrollTop
                  Review(true)
                }}
              >
                {t('核对译法', 'Review')}
                {chosen.size ? ' · ' + chosen.size : ''}
              </Btn>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
