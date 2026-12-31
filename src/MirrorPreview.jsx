import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useApp, call, uid, Btn, Modal } from './ui'

function usePreview(zh, paper, attempt, layout) {
  const [state, put] = useState({})
  useEffect(() => {
    const request = uid()
    let live = true
    call('mirror.preview', { request, paper, zh, layout })
      .then((data) => {
        if (live) put(data && !data.cancelled ? { data } : { missing: true })
      })
      .catch(() => {
        if (live) put({ error: true })
      })
    return () => {
      live = false
      call('mirror.cancel', { request }).catch(() => {})
    }
  }, [paper, zh, attempt, layout])
  return state
}

function Summary({ row }) {
  const { t } = useApp()
  const labels = [
    t('便笺 ', 'Notes ') + row.notes,
    row.archived && t('其中归档 ', 'archived ') + row.archived,
    t('标注 ', 'Highlights ') + row.marks,
    row.images && t('图片 ', 'Images ') + row.images,
  ].filter(Boolean)
  return <small>{labels.join(' · ')}</small>
}

function Document({ paper, zh, back, layout }) {
  const { t } = useApp()
  const { data, missing, error } = usePreview(zh, paper, 0, layout)
  const ref = useRef()
  React.useLayoutEffect(() => ref.current.focus(), [])
  return (
    <>
      <button ref={ref} onClick={back}>
        <ArrowLeft size={16} />
        {t('全部论文', 'All papers')}
      </button>
      {data ? (
        <>
          <p>
            {t(
              '仅预览自动生成的 Markdown，按新建文件的相对路径显示。库内已有的手写内容不在此处。',
              'Only the generated Markdown is shown, with paths for a new file. Existing personal text stays in your vault.',
            )}
          </p>
          <Summary row={data} />
          <pre tabIndex={0} className="mirror-example">
            {data.body}
          </pre>
          {data.shortened && <p>{t('仅显示开头部分。', 'Only the beginning is shown.')}</p>}
        </>
      ) : (
        <p role="status">
          {error || missing
            ? t('无法生成此页，请返回后刷新范围。', 'This preview is unavailable. Go back and refresh.')
            : t('正在生成预览…', 'Preparing preview…')}
        </p>
      )}
    </>
  )
}

function Scope({ zh, refresh, layout }) {
  const { t } = useApp()
  const { data, missing, error } = usePreview(zh, undefined, 0, layout)
  const [query, search] = useState('')
  const [limit, more] = useState(20)
  const [paper, select] = useState(null)
  const origin = useRef()
  React.useLayoutEffect(() => {
    if (!paper && origin.current?.isConnected) origin.current.focus({ preventScroll: true })
  }, [paper])
  const matches = React.useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return (
      data &&
      (term
        ? data.rows.filter((row) => row.title.toLocaleLowerCase().includes(term) || row.id.startsWith(term))
        : data.rows)
    )
  }, [query, data])
  if (!data)
    return (
      <p role="status">
        {error || missing ? (
          <>
            {t('未能核对范围。', 'Could not check the scope.')}{' '}
            <Btn onClick={refresh}>{t('重试', 'Retry')}</Btn>
          </>
        ) : (
          t('正在本机核对当前内容…', 'Reviewing current material locally…')
        )}
      </p>
    )
  return (
    <>
      <div hidden={!!paper}>
        <div className="row wrap">
          <strong>{t('目前涉及 ', 'Papers in scope · ') + data.rows.length + t(' 篇', '')}</strong>
          <span className="grow" />
          <Btn onClick={refresh}>{t('刷新', 'Refresh')}</Btn>
        </div>
        <Summary row={data.totals} />
        <p>
          {layout
            ? t(
                '每篇论文一份 Markdown，含题录、研究主题、最近阅读页、便笺、图片和标注。仅在本机预览，不会写入。',
                'Each paper gets a Markdown file with its citation, topic, last page, notes, images and highlights. This local preview writes nothing.',
              )
            : t(
                '仅查看本机书库，未访问目标目录。开启后，今后新增的便笺和标注也会同步。每篇合为一份，冲突时暂停。',
                'This preview reads only your library. Enabling sync also includes future notes and highlights. Each paper gets one file. Conflicts pause updates.',
              )}
        </p>
        {!!data.failed.length && (
          <div role="alert" className="warn">
            {t(
              '另有 ' + data.failed.length + ' 篇未能核对，未计入上方数量。',
              data.failed.length + ' additional papers could not be checked and are excluded above.',
            )}
            <span>
              {' '}
              {data.failed
                .slice(0, 4)
                .map((id) => id.slice(0, 10))
                .join(' · ')}
            </span>
          </div>
        )}
        {!!data.rows.length && (
          <>
            <input
              type="search"
              aria-label={t('筛选待同步论文', 'Filter papers in scope')}
              value={query}
              placeholder={t('搜索标题', 'Search titles')}
              onChange={(e) => {
                search(e.target.value)
                more(20)
              }}
            />
            <div className="mirror-list scroll">
              {matches.slice(0, limit).map((row) => (
                <button
                  key={row.id}
                  onClick={(e) => {
                    origin.current = e.currentTarget
                    select(row.id)
                  }}
                >
                  <span>
                    <strong>{row.title || row.id.slice(0, 12)}</strong>
                    <Summary row={row} />
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
              {!matches.length && <p>{t('没有匹配的论文。', 'No matching papers.')}</p>}
              {matches.length > limit && (
                <Btn onClick={() => more(limit + 20)}>{t('显示更多', 'Show more')}</Btn>
              )}
            </div>
          </>
        )}
      </div>
      {paper && <Document paper={paper} zh={zh} layout={layout} back={() => select(null)} />}
    </>
  )
}

export function MirrorPreview({ close, layout }) {
  const { t, lang, config } = useApp()
  const language = config.mirrorLanguage || lang
  const [revision, refresh] = useState(0)
  return (
    <Modal title={t('同步范围预览', 'Preview sync scope')} close={close}>
      <div className="mirror-preview">
        <Scope
          key={language + revision}
          zh={language === 'zh'}
          layout={layout || config.workspaceLayout}
          refresh={() => refresh((n) => n + 1)}
        />
      </div>
    </Modal>
  )
}
