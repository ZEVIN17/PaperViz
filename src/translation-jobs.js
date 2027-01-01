import { batchLimit, compactPassages } from './translation-envelope.js'
import { translationService } from './translation-service.js'
import { translationQueue } from './translation-queue.js'
import { firstPageRequest, translateBlocks } from './translator.js'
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

function pageBlocks(p, target) {
  const prefix = target + '-' + p.num + '-'
  if (!p.ocrVersion)
    return p.blocks.map((block, i) => ({
      ...block,
      page: p.num,
      pageWidth: p.width,
      pageHeight: p.height,
      key: prefix + i,
    }))
  return p.blocks.map((block, i) => ({
    ...block,
    page: p.num,
    ocrVersion: p.ocrVersion,
    ocrActive: p.ocrActive,
    pageWidth: p.width,
    pageHeight: p.height,
    key: prefix + i,
  }))
}

// Keep the argument list bounded for long books and scan collections.
function flattenPages(chunks) {
  return chunks.length < 8192 ? [].concat(...chunks) : chunks.flat()
}

export function translationBlocks(pages, target) {
  const chunks = []
  for (const p of pages) if (p?.blocks?.length) chunks.push(pageBlocks(p, target))
  return flattenPages(chunks)
}

// Links already encode both coordinates. Look up only marked passages
// instead of allocating a second, document-wide map on each index update.
export function translationView() {
  // The indexer publishes immutable page records in new arrays. Retain
  // only the latest language per source page, scoped to this reader.
  const groups = new WeakMap()
  return (pages, target) => {
    const indexed = new Map()
    const chunks = []
    for (const p of pages) {
      if (!p?.blocks?.length) continue
      let entry = groups.get(p)
      if (!entry || entry.target !== target) {
        entry = { target, group: pageBlocks(p, target) }
        groups.set(p, entry)
      }
      indexed.set(p.num, entry.group)
      chunks.push(entry.group)
    }
    const all = flattenPages(chunks)
    const blocks = {
      get(key) {
        if (typeof key !== 'string') return
        // These are lookup hints only. Require an exact key match below.
        let page = 0,
          i = 0
        for (let j = key.indexOf('-') + 1; j < key.length; j++) {
          if (key[j] === '-') {
            page = i
            i = 0
          } else i = i * 10 + key.charCodeAt(j) - 48
        }
        const block = indexed.get(page)?.[i]
        if (block?.key === key) return block
      },
    }
    return { all, indexed, blocks }
  }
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
  job.backgroundIndex = true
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
          // Keep the review list stable across unrelated saves. Clone
          // once when a successful retry actually resolves a problem.
          for (const key of Object.keys(delta.items)) {
            if (!problems.has(key)) continue
            if (problems === state.problems) problems = new Map(problems)
            problems.delete(key)
          }
        }
        emit({ translations, problems })
      }
      return saved
    } catch (error) {
      // Invalidate the run before the writer releases the next queued
      // delta. Glossary/mark edits have no job and surface their own errors.
      if (active?.()) stop('failed', failureMessage(error, job.t))
      throw error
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
      old.controller.abort()
      for (const id of old.inFlight) call('connect.stop', { id }).catch(() => {})
    }
    emit({ phase, error, busy: false, overlapping: false })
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
    parallel,
    glossary,
    t,
    whole,
    refresh,
  }) {
    if (job || state.stale) return
    const incomplete = whole && !pages.every(Boolean)
    const request = (job = {
      controller: new AbortController(),
      inFlight: new Set(),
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
      const queue = translationQueue(provider, service, parallel, request.controller.signal)
      async function send(text, passages) {
        const compact = provider === 'local' && compactPassages(text, service.expected.model, target)
        const id = uid()
        request.inFlight.add(id)
        try {
          const value = await call('connect.translate', {
            id,
            text: compact ? compact.text : text,
            passages,
            envelope: compact ? 'letters' : undefined,
            lang: target,
            glossary,
            provider,
            expected: service.expected,
          })
          return compact ? compact.restore(value) : value
        } finally {
          request.inFlight.delete(id)
        }
      }
      const maxBatchChars = batchLimit(provider, service.expected?.model, target)
      const needsText = (b) => b && (refresh || !editionAt(state.translations, b)?.text)
      function fail(e) {
        // Invalidate before another worker can commit or release its slot.
        if (active()) stop('failed', failureMessage(e, t))
      }
      async function query(text, passages) {
        try {
          return await queue.query(() => send(text, passages))
        } catch (e) {
          fail(e)
          throw e
        }
      }
      let first
      async function prime() {
        if (
          !active() ||
          state.phase !== 'parsing' ||
          request.paused ||
          request.backgroundIndex ||
          request.pages.every(Boolean)
        )
          return
        const { page, offset } = request.position.current ?? {}
        const source = request.pages[page - 1]
        if (!source?.blocks?.length || source.num !== page) return
        const blocks = pageBlocks(source, target).filter(needsText)
        const wire = firstPageRequest(blocks, offset, maxBatchChars)
        if (!wire) return
        const start = (first = { page, offset, blocks, wire, held: true })
        start.reply = query(wire.text, wire.passages)
        if (active()) emit({ overlapping: true })
        try {
          await start.reply
        } finally {
          start.held = false
        }
        // Indexing finished first. Keep the same slot through validation,
        // any repairs and the commit. Otherwise release it immediately.
        await start.worker
      }
      if (whole && !request.pages.every(Boolean)) {
        emit({ phase: 'parsing', overlapping: false })
        // Other automatic queues need a probe anyway. Keep the Codex
        // first wave together, as measured on both Luna and Terra.
        let canStartEarly = provider !== 'codex'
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
          // A free slot can notify a subscriber synchronously. Arm the
          // wake-up before dispatch so a completion or stop cannot be lost.
          const wake = Promise.withResolvers()
          request.wake = wake.resolve
          // Only the foreground reader's committed page is eligible. A
          // missing-only background import may have skipped an OCR conflict.
          if (
            canStartEarly &&
            !request.backgroundIndex &&
            request.pages[request.position.current?.page - 1]
          ) {
            canStartEarly = false
            queue.schedule(prime).catch(fail)
          }
          // Wake on an actual index event, pause or cancellation. There is
          // no polling timeout or timer-driven progress.
          await wake.promise
          request.wake = null
        }
        if (!active()) return
      }
      // Indexing may have finished while the prior transaction drained.
      if (whole && (incomplete || request.pages !== pages)) items = translationBlocks(request.pages, target)
      if (!items.length)
        throw Error(
          t('没有可提取的文字，请先识别原页。', 'No text was found. Run OCR on the source first.'),
        )
      const pending = items.filter(needsText)
      const requested = new Map(pending.map((b) => [b.key, b]))
      const changed = () =>
        Error(t('原文已变化，请继续翻译。', 'Source changed. Resume to use the new text.'))
      if (first) {
        const current = pending.filter((b) => b.page === first.page)
        if (
          current.length !== first.blocks.length ||
          current.some((b, i) => {
            const old = first.blocks[i]
            return (
              b.key !== old.key ||
              b.text !== old.text ||
              b.ocrVersion !== old.ocrVersion ||
              !!b.ocrActive !== !!old.ocrActive
            )
          })
        )
          throw changed()
      }
      emit({ phase: 'translating', overlapping: false })
      await translateBlocks(pending, {
        active,
        concurrency: whole ? queue.concurrency : 1,
        probe: whole && queue.probe,
        schedule: (next) => {
          // Never reserve a second slot for the one request already in flight.
          if (first?.held && !first.worker) return (first.worker = next())
          return queue.schedule(next)
        },
        maxBatchChars,
        priority: () => first ?? request.position.current,
        onIssue: check.hold,
        query: (text, passages) => {
          if (!first) return query(text, passages)
          const { wire, reply } = first
          first = null
          if (wire.text !== text || wire.passages !== passages) throw changed()
          return reply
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
              throw changed()
            delta.sources[key] = b.text
            if (b.ocrVersion) (delta.editions ??= {})[b.page] = b.ocrVersion
          }
          // Refusal streaks follow response order, not disk latency.
          check.saved()
          await write(delta, active)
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
