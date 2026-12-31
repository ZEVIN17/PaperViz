import { batchLimit, compactPassages } from './translation-envelope.js'
import { translationService } from './translation-service.js'
import { translateBlocks } from './translator.js'
import {
  editionAt,
  editionIndex,
  passageReview,
  translationWriter,
  withEdition,
} from './translation-session.js'

// A reader can disappear while a provider call or an SQLite commit is in
// flight. The document, its writer and its request token have one owner.
// Keep only a small receipt once no reader or outstanding work needs them.
const sessions = new Map()
const receipts = new Map()
function failureMessage(error, t) {
  const text = String(error.message || error).replace(/^Error invoking remote method 'call': Error: /, '')
  const code = text.match(/^HTTP (5\d\d)\b/)?.[1]
  if (code)
    return (
      t('翻译服务暂时不可用，请稍后再试。', 'The translation service is unavailable. Try again shortly.') +
      ' (HTTP ' +
      code +
      ')'
    )
  return text
}

export function translationBlocks(pages, target) {
  return pages.flatMap(
    (p) =>
      p?.blocks?.map((block, i) => ({
        ...block,
        page: p.num,
        ...(p.ocrVersion && { ocrVersion: p.ocrVersion, ocrActive: p.ocrActive }),
        pageWidth: p.width,
        pageHeight: p.height,
        key: target + '-' + p.num + '-' + i,
      })) || [],
  )
}

export function reconcileTranslations(config, papers) {
  if (!sessions.size) return
  const key = translationService(config, (zh) => zh).key
  for (const [id, session] of sessions) {
    const job = session.running()
    if (!job) continue
    if (papers?.some((p) => p.id === id && p.deleted)) session.stop('cancelled')
    else if (job.service !== key || !config.translationReady)
      session.stop(
        'paused',
        job.t(
          '翻译服务已更改，请核对后继续。',
          'The provider changed. Check the new destination before resuming.',
        ),
      )
  }
}

// No extra PDF worker or second password prompt. On leaving a partially
// indexed paper, hand the existing document to just the outstanding scan.
export function continueTranslationIndex(id, doc, indexPages) {
  const session = sessions.get(id)
  const job = session?.running()
  if (!job?.whole || job.indexing || job.pages.every(Boolean)) return false
  job.indexing = doc
  const active = () => session.running() === job && job.indexing === doc
  indexPages({
    id,
    doc,
    cache: job.pages.slice(),
    alive: active,
    paused: () => false,
    missingOnly: true,
    progress: (pages) => {
      if (active()) session.observe(pages, false)
    },
    error: () => {},
  })
    .then((failed) => {
      if (active() && failed.length) session.observe(job.pages, true)
    })
    .catch((e) => {
      if (active()) session.stop('failed', e.message)
    })
    .finally(() => {
      if (job.indexing === doc) job.indexing = null
      doc.loadingTask.destroy().catch(() => {})
    })
  return true
}

// The reader owns the live OCR layer even when a different tool is open.
export function observeTranslationIndex(id, pages, paused, position) {
  sessions.get(id)?.observe(pages, paused, position)
}

export function translationSession(id, prior, call, uid) {
  if (sessions.has(id)) return sessions.get(id)
  const receipt = receipts.get(id)
  const listeners = new Set()
  let job,
    pending = 0
  let stamp = prior?.stamp
  let writer = newWriter(prior)
  let state = {
    translations: editionIndex(prior),
    glossary: prior?.glossary || '',
    problems: new Map(),
    busy: false,
    phase: receipt?.phase || 'idle',
    target: receipt?.target,
    // A background task can finish after Reader loaded its records but
    // before the user first opens the lens. Re-read only in that race.
    stale: Boolean(receipt?.stamp && receipt.stamp !== stamp),
  }
  function emit(patch) {
    state = { ...state, ...patch }
    listeners.forEach((notify) => notify())
  }
  function retire() {
    if (job || pending || listeners.size || sessions.get(id) !== session) return
    sessions.delete(id)
    if (!stamp && !state.target) return
    receipts.delete(id)
    receipts.set(id, { stamp, phase: state.phase, target: state.target })
    if (receipts.size > 64) receipts.delete(receipts.keys().next().value)
  }
  function refresh() {
    if (state.stale && !pending) {
      pending++
      emit({ error: '' })
      call('records', { id, reader: true })
        .then((records) => {
          const row = records.tr?.find((r) => r.id === 'all')
          stamp = row?.stamp
          writer = newWriter(row)
          emit({ stale: false, translations: editionIndex(row), glossary: row?.glossary || '' })
        })
        .catch((e) => emit({ error: e.message }))
        .finally(() => {
          pending--
          retire()
        })
    }
  }
  function subscribe(notify) {
    listeners.add(notify)
    sessions.set(id, session)
    refresh()
    return () => {
      listeners.delete(notify)
      retire()
    }
  }
  function newWriter(row) {
    return translationWriter(row, (delta) => call('tr.delta', { paper: id, ...delta }), uid)
  }
  async function write(delta, active) {
    pending++
    try {
      const saved = await writer.write(delta, active)
      if (!saved) return
      stamp = saved.stamp
      if ('glossary' in delta) emit({ glossary: delta.glossary })
      else {
        const translations = withEdition(state.translations, delta, saved.variants)
        let problems = state.problems
        if (delta.items && problems.size) {
          problems = new Map(problems)
          for (const key of Object.keys(delta.items)) problems.delete(key)
        }
        emit({ translations, problems })
      }
      return saved
    } finally {
      pending--
      retire()
    }
  }
  function stop(phase = 'paused', error = '') {
    const old = job
    job = null
    if (old) {
      old.wake?.()
      if (old.inFlight) call('connect.stop', { id: old.id }).catch(() => {})
    }
    emit({ phase, error, busy: false })
    retire()
  }
  function observe(pages, paused, position) {
    if (!job || !pages.length) return
    if (position) {
      job.position = position
      job.indexing = false
    }
    if (pages.some((p, i) => p && job.pages[i] && job.pages[i].ocrVersion !== p.ocrVersion)) {
      stop(
        'paused',
        job.t(
          '文字层已切换，翻译已暂停。核对原文后可继续。',
          'Text layer changed. Translation paused for review.',
        ),
      )
      return
    }
    job.pages = pages
    job.paused = paused
    job.wake?.()
  }
  async function run({
    items,
    pages,
    position,
    paused,
    target,
    provider,
    service,
    glossary,
    t,
    whole,
    refresh,
  }) {
    if (job || state.stale) return
    const request = (job = {
      id: uid(),
      pages,
      position,
      paused,
      service: service.key,
      t,
      whole,
    })
    const active = () => job === request
    const check = passageReview(
      (issues) => {
        const problems = new Map(state.problems)
        for (const issue of issues) problems.set(issue.key, issue)
        emit({ problems })
      },
      () =>
        stop(
          'paused',
          t(
            '连续三段没有收到可用译文，翻译已暂停。',
            'No usable translation for three consecutive passages. Paused with progress saved.',
          ),
        ),
    )
    sessions.set(id, session)
    emit({ phase: 'preparing', busy: true, whole, target, error: '', started: performance.now() })
    try {
      // Let any already-issued transaction settle before computing the gaps.
      await writer.idle()
      if (!active()) return
      if (whole && !request.pages.every(Boolean)) {
        emit({ phase: 'parsing' })
        while (active() && !request.pages.every(Boolean)) {
          if (request.paused) {
            stop(
              'paused',
              t(
                '请先继续索引，待原页就绪后再继续翻译。',
                'Resume indexing first, then resume translation when the source is ready.',
              ),
            )
            return
          }
          // Wake on an actual index event, pause or cancellation. There is
          // no polling timeout or timer-driven progress.
          await new Promise((wake) => {
            request.wake = wake
          })
        }
        if (!active()) return
        items = translationBlocks(request.pages, target)
      }
      if (!items.length)
        throw Error(
          t('没有可提取的文字，请先识别原页。', 'No text was found. Run OCR on the source first.'),
        )
      const pending = items.filter((b) => b && (refresh || !editionAt(state.translations, b)?.text))
      const requested = new Map(pending.map((b) => [b.key, b]))
      emit({ phase: 'translating' })
      await translateBlocks(pending, {
        active,
        maxBatchChars: batchLimit(provider, service.expected?.model, target),
        priority: () => request.position.current,
        onIssue: check.hold,
        query: async (text) => {
          const compact = provider === 'local' && compactPassages(text, service.expected.model, target)
          request.inFlight = true
          try {
            const value = await call('connect.translate', {
              id: request.id,
              text: compact ? compact.text : text,
              envelope: compact ? 'letters' : undefined,
              lang: target,
              glossary,
              provider,
              expected: service.expected,
            })
            return compact ? compact.restore(value) : value
          } finally {
            request.inFlight = false
          }
        },
        write: async (next) => {
          const delta = { items: next, sources: {} }
          for (const key of Object.keys(next)) {
            const b = requested.get(key)
            const page = request.pages[b.page - 1]
            if (
              b.text !== page?.blocks[Number(key.split('-')[2])]?.text ||
              b.ocrVersion !== page?.ocrVersion
            )
              throw Error(t('原文已变化，请继续翻译。', 'Source changed. Resume to use the new text.'))
            delta.sources[key] = b.text
            if (b.ocrVersion) (delta.editions ??= {})[b.page] = b.ocrVersion
          }
          if (await write(delta, active)) check.saved()
        },
      })
      if (!active()) return
      const held = pending.some((b) => !check.pending(b))
      stop(held ? 'paused' : 'saved')
    } catch (e) {
      if (active()) stop('failed', failureMessage(e, t))
    }
  }
  const session = {
    subscribe,
    snapshot: () => state,
    running: () => job,
    run,
    stop,
    write,
    observe,
    refresh,
  }
  return session
}
