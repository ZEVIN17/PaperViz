import { usePrintIntent } from './print-intent'
import React, { useState, useRef, useEffect, useMemo, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Link2, Unlink2, FileDown, Bookmark, Settings2, RotateCw, ArrowUpRight, Square } from 'lucide-react'
import { useReading } from './reading-context'
import { GlossaryDialog } from './GlossaryDialog'
import { Btn, call, useApp, uid, Picker } from './ui'
import { translationService } from './translation-service'
import { ReadingMenu } from './ReadingMenu'
import { translationView, translationSession } from './translation-jobs'
import {
  matchesTranslation,
  translationHighlights,
  editionAt,
  editionProjection,
  passageReason,
} from './translation-session'
import { companion } from './sample'
import { Folio } from './Folio'
import { TranslationPreview, TranslationWait } from './TranslationWait'
import './translation.css'
import { Lens, LensSwitch } from './Lens'
export function Translation() {
  const {
    paper,
    patch,
    id,
    page,
    pages,
    panel,
    records,
    focus,
    go,
    setHover,
    position,
    pdf,
    marks,
    change,
    paused,
  } = useReading()
  const { config: c, t, toast, settings, lib, pref, set } = useApp()
  const [mode, Mode] = useState(() =>
    (paper.metadata.lensMode ?? pref.lensMode) === 'paper' ? 'paper' : 'words',
  )
  const [menu, Menu] = useState(null)
  const [opened, Opened] = useState(false)
  const [preview, setPreview] = useState(null)
  const [continuous, setContinuous] = useState(false)
  const reading = useRef({ scale: 1 })
  const [opening, openingPaper] = useState(false)
  function chooseMode(next, remember = true) {
    openingPaper(next === 'paper' && mode === 'words' && complete && !!pages[position.current.page - 1])
    Mode(next)
    if (remember) {
      patch({ lensMode: next })
      if (pref.lensMode !== next) set({ lensMode: next })
    }
    setHover(null)
  }
  const prior = records.tr?.find((row) => row.id === 'all')
  const [session] = useState(() => translationSession(id, prior, call, uid))
  const task = useSyncExternalStore(session.subscribe, session.snapshot)
  const { busy, translations, problems } = task
  const [linked, L] = useState(true),
    [exportProgress, progress] = useState(''),
    [target, T] = useState(
      task.busy ? task.target : paper.metadata.translationTarget === 'en' ? 'en' : 'zh',
    ),
    [choosingTerms, ChooseTerms] = useState(false),
    [draftGlossary, G] = useState(null),
    [status, Y] = useState(''),
    [selected, S] = useState(),
    [reveal, setReveal] = useState(),
    [exportStage, P] = useState('')
  const glossary = draftGlossary ?? task.glossary
  const show = Boolean(exportStage)
  const exporting = useRef(),
    s = paper.metadata.sample && paper.id === lib.sampleHash && target === 'zh',
    last = useRef(),
    marking = useRef(false)
  const [view] = useState(translationView)
  const { all, indexed, blocks } = useMemo(() => view(pages, target), [pages, target])
  const current = useRef()
  current.current = { pages, marks, change }
  const project = useMemo(() => editionProjection(indexed, s ? companion : null), [indexed, s])
  const {
    count,
    progress: textProgress,
    pages: values,
    high,
    readable,
  } = useMemo(() => project(translations), [project, translations])
  const visibleHigh = useMemo(() => translationHighlights(high, marks, blocks), [high, marks, blocks])
  function tr(b) {
    if (s && !b.ocrActive) return companion(b.text)
    return editionAt(translations, b)?.text
  }
  const review = useMemo(
    () => (problems.size ? all.filter((b) => problems.get(b.key)?.source === b.text) : []),
    [problems, all],
  )
  const next = review.length && review[(review.findIndex((b) => b.key === selected) + 1) % review.length]
  function locateIssue() {
    Opened(true)
    S(next.key)
    setReveal({ key: next.key, page: next.page, offset: Math.max(0, next.y - 0.09) })
    if (linked) go(next.page, Math.max(0, next.y - 0.09), false)
  }
  React.useLayoutEffect(() => {
    if (panel === 'translate' && focus?.target === 'translate' && focus.request !== last.current) {
      last.current = focus.request
      Mode('words')
      S(null)
    }
  }, [panel, focus])
  const service = useMemo(() => translationService(c, t), [c, t])
  const speed = pref.translationParallel?.[c.translation] || 'auto'
  const reportSaveError = (error) => {
    Y(error.message)
    toast(error)
  }
  const editions = useRef([])
  React.useLayoutEffect(() => {
    const previous = editions.current
    const versions = pages.map((p) => (p ? (p.ocrVersion ?? null) : undefined))
    editions.current = versions
    const changed = (v, i) => v !== undefined && previous[i] !== undefined && previous[i] !== v
    if (!versions.some(changed)) return
    const i = Number(selected?.split('-')[1]) - 1
    if (changed(versions[i], i)) {
      S(null)
      setHover(null)
    }
  }, [pages])
  function run(items, refresh = false, whole = false) {
    if (busy || s || show || task.stale) return
    if (!c.translationReady) {
      settings('ai')
      return
    }
    if (whole) {
      Opened(false)
      S(null)
      setHover(null)
      setReveal(null)
    }
    Y('')
    session.run({
      items,
      pages,
      position,
      paused,
      target,
      provider: c.translation,
      service,
      parallel: speed,
      glossary,
      t,
      whole,
      refresh,
    })
  }
  useEffect(
    () => () => {
      exporting.current = null
    },
    [id],
  )
  function cancelExport() {
    if (exportStage !== 'running' || !exporting.current) return
    exporting.current.cancelled = true
    P('stopping')
  }
  async function download() {
    if (exporting.current || session.running()) return
    const uncertain = pages.filter((p) => !p.blocks.length).map((p) => p.num)
    if (
      uncertain.length &&
      !confirm(
        t(
          '以下页没有可提取的文字。仍保留未译原页并标明缺失？',
          'These pages have no readable text. Keep clearly flagged untranslated originals?',
        ) +
          ' ' +
          uncertain.join(', '),
      )
    )
      return
    const task = {}
    exporting.current = task
    const active = () => exporting.current === task && !task.cancelled && current.current.pages === pages
    P('running')
    Y('')
    progress('')
    try {
      call('print.prepare', { kind: 'edition' }).catch(() => {})
      const { dual } = await import('./export')
      if (!active()) return
      let mode, counts
      const bytes = await dual(
        await call('read', { id }),
        pages.map((p) => ({ ...p, translations: values.get(p.num) || [] })),
        (html) => call('print', { html }),
        (edition, stats) => {
          mode = edition
          counts = stats
        },
        {
          pdf,
          active,
          allowUntranslated: uncertain.length > 0,
          allowNoteEdition: pages.some((p) => p.ocrActive),
          progress: (n, total) => {
            if (active()) progress(n + '/' + total)
          },
        },
      )
      if (!active()) return
      if (
        mode === 'annotated' &&
        counts.notes > 0 &&
        !confirm(
          t(
            '有 ' + counts.notes + ' 段无法安全替换，已保留原页并在末尾添加链接译注。保存带译注版本？',
            counts.notes +
              ' passages will remain intact with linked notes at the end. Save this annotated edition?',
          ),
        )
      )
        return
      if (!active()) return
      const suffix =
        mode === 'annotated' && counts.notes > 0
          ? t(' - 附译注 - ', ' - Translation notes - ') + new Date().toISOString().replace(/[:.]/g, '-')
          : ''
      P('saving')
      if (await call('export', { bytes, name: paper.title + ' - ' + target + suffix + '.pdf' }))
        toast(
          mode === 'annotated'
            ? t('已保存双语 PDF · 含译注', 'Bilingual PDF saved · With translation notes')
            : t('已保存双语 PDF', 'Bilingual PDF saved'),
        )
    } catch (e) {
      if (active()) Y(e.message)
    } finally {
      call('print.discard', { kind: 'edition' }).catch(() => {})
      if (exporting.current === task) {
        if (!task.cancelled && current.current.pages !== pages)
          Y(
            t(
              '原文已变化，已停止导出。请核对后重试。',
              'Export stopped because the source changed. Review before retrying.',
            ),
          )
        exporting.current = null
        P('')
      }
    }
  }
  async function mark(b) {
    if (busy || marking.current) return
    marking.current = true
    const adding = !visibleHigh[b.key]
    const next = adding || visibleHigh[b.key] === 'linked' ? 'linked' : false
    const delta = {
      high: { [b.key]: next },
      sources: { [b.key]: b.text },
      ...(b.ocrVersion && { editions: { [b.page]: b.ocrVersion } }),
    }
    try {
      await session.write(delta)
      const latest = current.current.marks
      const rest = latest.filter((m) => !matchesTranslation(m, b))
      if (adding)
        rest.push({
          ...b,
          id: uid(),
          color: '#ffcf59',
          text: tr(b),
          source: b.text,
          translationKey: b.key,
          rects: b.ocrActive ? [] : b.rects || [],
        })
      if (adding || rest.length !== latest.length) current.current.change(rest)
    } catch (e) {
      reportSaveError(e)
    } finally {
      marking.current = false
    }
  }
  const [header, mount] = useState(null)
  React.useLayoutEffect(() => {
    mount(panel === 'translate' ? document.getElementById('pv-tr-controls') : null)
  }, [panel])
  const active = panel === 'translate'
  const full = mode === 'paper'
  function closePreview() {
    setPreview(null)
    // The entry point disappears when the final batch lands with the dialog open.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        header?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    if (!active || !full || !readable) setPreview(null)
  }, [active, full, readable])
  const pageCount = useMemo(() => pages.filter(Boolean).length, [pages])
  const parsed = pageCount === pages.length
  const missing = useMemo(() => pages.find((p) => p && !p.blocks?.length), [pages])
  const processed = (s || !task.stale) && all.length > 0 && count === all.length && parsed
  const complete = processed && !missing
  const sampleOcr = s && pages.some((p) => p?.ocrActive)
  const stage = task.target === target ? task.phase : 'idle'
  const printIntent = usePrintIntent('edition', active && full && complete && !busy && !show)
  const interrupted = ['paused', 'cancelled', 'failed'].includes(stage)
  const checking = !s && task.stale
  const waiting =
    !s && !checking && ((busy && task.whole) || (!complete && !opened && (count > 0 || interrupted)))
  const passages = !complete && opened && !waiting && !checking
  const intro = !waiting && !complete && !passages && !checking
  // Mount a translated sheet only once every source passage has a value.
  // While the active page is actually being painted, keep the same waiting
  // surface. Existing editions and tasks completed elsewhere skip it.
  const [arriving, arrive] = useState(false)
  React.useLayoutEffect(() => {
    if (active && full && task.whole && busy) arrive(true)
    else if (!active || !full || !complete) arrive(false)
  }, [active, full, busy, task.whole, complete])
  const painting = arriving && complete && !busy
  const finish = React.useCallback(() => {
    arrive(false)
    openingPaper(false)
  }, [])
  let phase = complete ? 'complete' : passages ? 'passages' : 'idle'
  if (checking) phase = 'checking'
  else if (painting) phase = 'typesetting'
  else if (waiting) {
    phase = busy || interrupted ? stage : 'paused'
    if (!busy && processed && missing) phase = 'scan'
  }
  const reviewButton =
    !busy && next ? (
      <Btn className="pv-review" onClick={locateIssue} icon={ArrowUpRight}>
        {review.length +
          t(' 段待核对', ' to review') +
          ' · p. ' +
          next.page +
          ' · ' +
          passageReason(problems.get(next.key).issue, t)}
      </Btn>
    ) : null
  // Keep the last lookup in place only for the first page handoff. A slow
  // or unavailable page falls back to its normal, interactive loading UI.
  const handoff = active && full && opening && complete && !waiting
  useEffect(() => {
    if (!handoff) {
      if (opening) openingPaper(false)
      return
    }
    const limit = setTimeout(() => openingPaper(false), 300)
    return () => clearTimeout(limit)
  }, [handoff, opening])
  const controls = (
    <div className="controls pv-tr-bar">
      <LensSwitch t={t} mode={mode} busy={busy} onChange={chooseMode} />
      <div className="lens-more" hidden={full} ref={Menu} />
      {full && (
        <>
          {(complete || passages) && (
            <Btn
              label={t('同步滚动', 'Sync scrolling')}
              icon={linked ? Link2 : Unlink2}
              active={linked}
              className="lens-sync"
              onClick={() => L(!linked)}
            />
          )}
          <ReadingMenu icon={Settings2} label={t('翻译设置', 'Translation settings')} form align="start">
            {(close) => (
              <>
                {(complete || passages) && (
                  <Btn
                    className="lens-sync-mini"
                    active={linked}
                    icon={linked ? Link2 : Unlink2}
                    onClick={() => L(!linked)}
                  >
                    {t('同步滚动', 'Sync scrolling')}
                  </Btn>
                )}
                {complete && (
                  <Btn
                    onClick={() => {
                      close()
                      setContinuous(!continuous)
                      S(null)
                      setHover(null)
                    }}
                  >
                    {continuous
                      ? t('返回保版对照', 'Return to page layout')
                      : t('逐段对照', 'View passages')}
                  </Btn>
                )}
                <label>
                  {t('译入', 'Translate into')}
                  <Picker
                    label={t('译入', 'Translate into')}
                    value={target}
                    disabled={busy || show || task.stale}
                    options={{ zh: '简体中文', en: 'English' }}
                    onChange={(v) => {
                      if (!busy && !show) {
                        patch({ translationTarget: v })
                        T(v)
                        setContinuous(false)
                        Opened(false)
                        S(null)
                        Y('')
                      }
                    }}
                  />
                </label>
                <Btn
                  icon={ArrowUpRight}
                  disabled={busy || task.stale}
                  onClick={() => {
                    close()
                    settings('ai')
                  }}
                >
                  {c.translationLabel || c.translation || t('选择翻译服务', 'Choose provider')}
                </Btn>
                {service.maximum > 1 && !s && (
                  <>
                    <label>
                      {t('并行翻译', 'Parallel requests')}
                      <Picker
                        label={t('并行翻译', 'Parallel requests')}
                        value={speed}
                        disabled={busy || show || task.stale}
                        options={{
                          auto: t('自动', 'Auto') + ' (≤' + service.concurrency + ')',
                          single: t('逐批', 'One at a time'),
                          two: '2',
                          four: '4',
                          ...(service.maximum >= 8 && { eight: '8' }),
                        }}
                        onChange={(v) =>
                          set({ translationParallel: { ...pref.translationParallel, [c.translation]: v } })
                        }
                      />
                    </label>
                    <small>
                      {t(
                        '仅用于全文。并行可能增加内存占用和瞬时用量。限流时请选择逐批。',
                        'Full papers only. More requests can raise memory and rate usage. Choose one at a time if limited.',
                      )}
                    </small>
                  </>
                )}
                <textarea
                  rows="3"
                  aria-label={t('术语表', 'Glossary')}
                  value={glossary}
                  disabled={busy || task.stale}
                  onChange={(e) => {
                    const text = e.target.value
                    G(text)
                    session.write({ glossary: text }).catch(reportSaveError)
                  }}
                  placeholder={t('术语表，每行一条', 'Glossary, one term per line')}
                />
                <Btn
                  icon={Bookmark}
                  disabled={busy || show || task.stale}
                  onClick={() => {
                    close()
                    ChooseTerms(true)
                  }}
                >
                  {t('从收藏添加术语', 'Add saved terms')}
                </Btn>
                {!s && (complete || passages) && (
                  <Btn
                    disabled={busy || show || !indexed.get(page)?.length}
                    icon={RotateCw}
                    onClick={() => {
                      close()
                      run(indexed.get(page), true)
                    }}
                  >
                    {t('重新翻译本页', 'Retranslate this page')}
                  </Btn>
                )}
              </>
            )}
          </ReadingMenu>
          <span className="grow" />
          {busy && !waiting && (
            <small>
              {count}/{all.length}
            </small>
          )}
          {show ? (
            <Btn
              label={
                exportStage === 'running'
                  ? t('取消导出', 'Cancel export')
                  : exportStage === 'saving'
                    ? t('正在保存', 'Saving')
                    : t('正在停止', 'Stopping')
              }
              disabled={exportStage !== 'running'}
              icon={exportStage === 'running' ? Square : undefined}
              onClick={cancelExport}
            >
              {exportStage === 'running' ? exportProgress || '…' : '…'}
            </Btn>
          ) : processed && !busy && !painting ? (
            <Btn
              {...printIntent}
              label={t('双语 PDF', 'Bilingual PDF')}
              icon={FileDown}
              onClick={download}
            />
          ) : !s && (passages || (busy && !waiting)) ? (
            <Btn
              disabled={!all.length && !busy}
              className="primary"
              onClick={busy ? () => session.stop('cancelled') : () => run(all, false, true)}
            >
              {busy ? t('停止', 'Stop') : count ? t('继续翻译', 'Resume') : t('全文翻译', 'Translate all')}
            </Btn>
          ) : null}
        </>
      )}
    </div>
  )
  return (
    <div
      hidden={!active}
      className="pane pv-translation"
      data-phase={phase}
      aria-busy={handoff || undefined}
    >
      {active && (header ? createPortal(controls, header) : controls)}
      {active && full && choosingTerms && (
        <GlossaryDialog
          key={id}
          glossary={glossary}
          close={() => ChooseTerms(false)}
          save={async (text, amount) => {
            await session.write({ glossary: text })
            G(text)
            toast(t('已加入本篇术语表 · ', 'Added to this glossary · ') + amount)
          }}
        />
      )}
      <Lens handoff={handoff} active={active && !full} menu={menu} all={all} tr={tr} />
      {active && full && (
        <>
          {checking && (
            <div className="paper-prep scroll" role="status">
              {task.error ? (
                <>
                  <p>{t('暂时无法读取已保存的译文。', 'Could not load the saved translation.')}</p>
                  <Btn onClick={session.refresh}>{t('重新读取', 'Reload')}</Btn>
                </>
              ) : (
                t('正在读取已保存的译文…', 'Loading saved translation…')
              )}
            </div>
          )}
          {intro && (
            <div className="paper-prep scroll">
              <div className="prep-art" aria-hidden="true">
                <i />
                <i />
              </div>
              <h2>{t('在原页旁读译文', 'Read side by side')}</h2>
              <p>
                {t(
                  '先翻正在读的地方。你可以随时查词、写便笺，或停下来以后继续。',
                  'Start where you are. Look up words, take notes or pause and resume later.',
                )}
              </p>
              <div className="prep-summary">
                <span>
                  {pages.length}
                  {t(' 页', ' pages')}
                </span>
                <span>{target === 'zh' ? '简体中文' : 'English'}</span>
                {c.translationReady && <span className="pv-destination">{service.target}</span>}
              </div>
              {s ? (
                <small role="status">
                  {sampleOcr
                    ? t(
                        '切回原文字层即可阅读示例随附的离线译文。',
                        'Switch back to the original text layer for the included offline translation.',
                      )
                    : t('正在载入示例译文…', 'Opening the included translation…')}
                </small>
              ) : (
                <>
                  <Btn
                    className="primary"
                    disabled={parsed && !all.length}
                    onClick={() => run(all, false, true)}
                  >
                    {c.translationReady
                      ? t('全文翻译', 'Translate all')
                      : t('连接翻译服务', 'Connect a provider')}
                  </Btn>
                  <Btn className="lens-link" disabled={!all.length} onClick={() => Opened(true)}>
                    {t('逐段对照', 'View passages')}
                  </Btn>
                  <small>
                    {t(
                      '开始翻译时，所选服务会收到原文段落和术语表。',
                      'Starting translation sends passages and glossary terms to your provider. ',
                    )}
                    {service.caution}
                  </small>
                </>
              )}
            </div>
          )}
          {(waiting || painting) && (
            <TranslationWait
              phase={phase}
              overlapping={task.overlapping}
              count={count}
              textProgress={textProgress}
              total={all.length}
              indexed={pageCount}
              pages={pages.length}
              started={task.started}
              scanPage={missing?.num}
              error={task.error}
              pause={() => session.stop('paused')}
              cancel={() => session.stop('cancelled')}
              resume={() => run(all, false, true)}
              passages={() => Opened(true)}
              preview={readable ? () => setPreview(position.current.page) : undefined}
              connected={c.translationReady}
              destination={service.target}
              caution={service.caution}
            >
              {reviewButton}
            </TranslationWait>
          )}
          {preview != null && readable && (
            <TranslationPreview
              indexed={indexed}
              values={values}
              initial={preview}
              close={closePreview}
              complete={complete && !busy}
            />
          )}
          {passages && (
            <small className="legend">
              {service.target ? (
                <span className="pv-destination">
                  {t('段落和术语将发到 ', 'Send passages and terms to ')}
                  {service.target} · {service.caution}
                </span>
              ) : (
                t('翻译前请连接服务', 'Connect a provider to translate')
              )}
            </small>
          )}
          {records.legacy?.map((edition, index, all) => (
            <Btn
              key={edition.id}
              onClick={() =>
                call('export', {
                  name: all.length > 1 ? 'translation-' + (index + 1) + '.pdf' : 'translation.pdf',
                  bytes: Uint8Array.from(atob(edition.data), (c) => c.charCodeAt(0)),
                })
              }
            >
              {t('导出旧站译本', 'Export legacy translation')}
              {all.length > 1 && ' ' + (index + 1) + (edition.topic ? ' · ' + edition.topic : '')}
            </Btn>
          ))}
          {missing && phase !== 'scan' && (
            <p className="warn">
              {t(
                '部分页面没有文字层。请先对原页执行 OCR，或在导出时确认保留未译原页。',
                'Some pages have no text layer. Run OCR or explicitly keep the untranslated pages.',
              )}
            </p>
          )}
          {status && <p className="warn">{status}</p>}
          {!waiting && !checking && task.target === target && task.error && (
            <p className="warn">{task.error}</p>
          )}
          {!waiting && reviewButton}
          {phase === 'complete' && (
            <span className="pv-translation-ready" role="status">
              {t('翻译完成', 'Translation complete')}
            </span>
          )}
          {(passages || (complete && !waiting)) && (
            <Folio
              passages={passages || (complete && continuous)}
              presented={handoff || painting ? finish : undefined}
              memory={reading}
              indexed={indexed}
              values={values}
              tr={tr}
              mark={mark}
              high={visibleHigh}
              linked={linked}
              selected={selected}
              select={S}
              reveal={reveal}
              issue={
                review.some((b) => b.key === selected)
                  ? passageReason(problems.get(selected).issue, t)
                  : null
              }
              busy={busy || show}
              run={s ? null : run}
            />
          )}
        </>
      )}
    </div>
  )
}
