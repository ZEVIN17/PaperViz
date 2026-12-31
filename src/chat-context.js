import { selectionPages } from './selection-pages.js'
// At most six complete turns plus six earlier questions can affect a reply.
// Never transport comparison material in the background, even in a branch
// or if the other half of a turn was truncated in an imported conversation.
export function historyFor(row, start) {
  const result = []
  const ms = row.messages
  for (let i = ms.length - 1; i > start && result.length < 24; i--) {
    const u = ms[i - 1],
      a = ms[i]
    if (a.role !== 'assistant' || u.role !== 'user') continue
    i--
    if (
      u.partial ||
      u.scope === 'compare' ||
      u.compare != null ||
      typeof u.content !== 'string' ||
      !u.content.trim() ||
      a.partial ||
      a.scope === 'compare' ||
      a.compare != null ||
      typeof a.content !== 'string' ||
      !a.content.trim()
    )
      continue
    // Build the complete log backwards, then restore chronology once.
    result.push({ role: a.role, content: a.content }, { role: u.role, content: u.content })
  }
  return result.reverse()
}
const pageNumber = (p, n) => Number.isSafeInteger(p) && p > 0 && p <= n
// Page membership can be checked. It doesn't establish that an answer
// is supported by the content of that page.
export function citationInfo(message, count) {
  const supplied = message.evidence?.noSource
    ? []
    : Array.isArray(message.sourcePages)
      ? message.sourcePages
      : message.scope === 'related' || message.scope === 'whole' || message.scope === 'readable'
        ? []
        : [message.page]
  // The readable-pages scope commonly supplies hundreds of ascending
  // page numbers but cites only a few. Verify the order and bounds before
  // taking the array path. Fall back to the Set for longer citation lists.
  let ordered = message.scope === 'readable' && supplied.length >= 16
  for (let i = 0; ordered && i < supplied.length; i++)
    ordered = pageNumber(supplied[i], count) && (!i || supplied[i] > supplied[i - 1])
  let approved = ordered ? null : new Set(supplied.filter((n) => pageNumber(n, count)))
  let checks = 0
  // Old questions saved all the selection rectangles but only the first
  // page number. Recover those origins on the question alone. Never grant
  // an old answer a citation that was not recorded on its own turn.
  const evidence = message.evidence
  if (
    message.role === 'user' &&
    message.scope === 'selection' &&
    evidence?.page === message.page &&
    !evidence?.derived &&
    !evidence?.image &&
    !evidence?.noSource &&
    Array.isArray(evidence?.rects)
  ) {
    for (const p of selectionPages({ rects: evidence.rects }, count)) approved.add(p)
  }
  const cites = new Set()
  const outside = new Set()
  if (message.scope !== 'compare') {
    const text = String(message.content)
    const label = /\[p\.\s*(\d+)\]/g
    let match
    while ((match = label.exec(text))) {
      const n = Number(match[1])
      if (!approved && ++checks > 8) approved = new Set(supplied)
      if (
        pageNumber(n, count) &&
        (message.scope === 'whole' || (approved ? approved.has(n) : supplied.includes(n)))
      )
        cites.add(n)
      else outside.add(n)
    }
  }
  return { context: approved ? [...approved] : supplied.slice(), cites, outside }
}
export function referencePages(message, count) {
  const { cites, context } = citationInfo(message, count)
  return message.role === 'assistant' ? [...cites] : context
}

export function noteTurn(m, count, t) {
  const { cites, context, outside } = citationInfo(m, count)
  const question = m.role === 'user'
  const pair = m.scope === 'compare'
  const cited = !question && cites.size > 0
  const pages = cited ? [...cites] : m.scope === 'readable' ? [] : context
  const evidence = question && (m.scope === 'selection' || !m.scope) ? m.evidence : null
  const selection =
    evidence &&
    !evidence.image &&
    !evidence.derived &&
    !evidence.noSource &&
    Array.isArray(evidence.rects) &&
    evidence.rects.length
      ? evidence
      : undefined
  return {
    ...(selection && { selection }),
    text: [question ? t('我的问题', 'My question') : 'AI', m.model, m.content].filter(Boolean).join(' · '),
    source:
      typeof evidence?.source === 'string'
        ? evidence.source
        : !evidence?.derived && typeof evidence?.text === 'string'
          ? evidence.text
          : '',
    page: m.page,
    sourcePages: pages,
    noSource: !pages.length,
    compare: pair ? m.compare : undefined,
    coverage: textPageLabel(m, count, t),
    pageLabel: pair
      ? t('对照材料', 'Compared passages')
      : cited
        ? t('回答引用', 'Cited in answer')
        : t('提问材料', 'Question context'),
    warning:
      !question && outside.size
        ? t(
            '有页码不在提问材料中，请核对原文',
            'Some cited pages were outside the question context. Check the paper.',
          )
        : '',
  }
}

// An unindexed page can still acquire text. An indexed blank, scan or
// image-only page needs a deliberate decision to use the remaining pages.
export function textScope(pages, scope, page) {
  if (scope === 'page') {
    const source = pages[page - 1]
    return {
      material: source?.body?.trim() ? source.body : '',
      pending: source ? [] : [page],
      missing: source && !source.body?.trim() ? [page] : [],
      included: [],
    }
  }
  if (scope !== 'whole' && scope !== 'readable') return null
  const pending = [],
    missing = [],
    included = []
  for (let i = 0; i < pages.length; i++) {
    if (!pages[i]) pending.push(i + 1)
    else if (!pages[i].body?.trim()) missing.push(i + 1)
    else included.push(i + 1)
  }
  const stopped = pending.length || (scope === 'whole' && missing.length)
  return {
    pending,
    missing,
    included,
    material: stopped ? '' : included.map((n) => '[p. ' + n + '] ' + pages[n - 1].body).join('\n'),
  }
}

export function textPageLabel(message, count, t) {
  if (message.scope !== 'readable' || !Array.isArray(message.sourcePages)) return ''
  const n = new Set(message.sourcePages.filter((p) => pageNumber(p, count))).size
  return t('仅含文字页 · ' + n + '/' + count, 'Text pages only · ' + n + '/' + count)
}
