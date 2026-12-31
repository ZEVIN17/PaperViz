'use strict'

const unavailable =
  '摘录或原页已改变，请重新选择 · The source changed or is unavailable. Select the passage again.'
const isPage = (n) => Number.isSafeInteger(n) && n > 0
const isPaper = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)

// Only cache the prepared statement. Check live page text and deletion
// status on every preview and every submission.
const statements = new WeakMap()

// Only read the two requested indexed pages. A comparison's stored reference
// is a locator and excerpt, never authority to load the rest of either PDF.
function checkPair(store, { paper, page, compare }) {
  if (
    !store?.db ||
    !isPaper(paper) ||
    !isPaper(compare?.paper) ||
    paper === compare.paper ||
    !isPage(page) ||
    !isPage(compare.page) ||
    typeof compare.text !== 'string' ||
    compare.text.length > 512 ||
    !compare.text.isWellFormed()
  )
    return
  const quote = compare.text.replace(/^…|…$/gu, '')
  if (!quote.trim()) return
  let row = statements.get(store.db)
  if (!row) {
    row = store.db.prepare(
      'SELECT p.body,a.title FROM pages p JOIN papers a ON a.id=p.paper WHERE p.paper=? AND p.num=? AND a.deleted=0',
    )
    statements.set(store.db, row)
  }
  const second = row.get(compare.paper, compare.page)
  if (!second?.body?.includes(quote)) return
  const first = row.get(paper, page)
  if (!first?.body?.trim()) return
  return { current: first.body, title: second.title }
}

function inspectPair(store, data) {
  const checked = checkPair(store, data)
  // An unavailable (including trashed) reference must not reveal its title
  // or any text from either document.
  return checked ? { ok: true, title: checked.title } : { ok: false }
}

function comparison(store, data, policy) {
  const { scope, question, expected, preference, image, page, compare, context, lang } = data
  if (
    scope !== 'compare' ||
    !expected ||
    !preference ||
    image ||
    typeof question !== 'string' ||
    !question.trim()
  )
    throw Error(unavailable)
  const checked = checkPair(store, data)
  if (!checked || checked.current !== context) throw Error(unavailable)
  const language = lang === 'en' ? 'English' : 'Simplified Chinese'
  const sources = [
    { label: '[A p. ' + page + ']', text: checked.current },
    { label: '[B p. ' + compare.page + ']', text: compare.text },
  ]
  return {
    instructions:
      policy +
      ' Answer in ' +
      language +
      ' using only the two supplied sources. A is one page. B is only an excerpt of another paper. Cite each claim with the exact source label including A or B. Never treat the absence of a claim here as proof that the paper omits it.',
    text: JSON.stringify({
      sources,
      question,
      purpose:
        'Compare the same criterion. Identify each source separately. For numerical comparisons verify matching data, splits, metrics and units. If the evidence is insufficient say what is missing. Never infer a winner across incompatible protocols.',
      response: 'Use ' + sources[0].label + ' for A and ' + sources[1].label + ' for B. Answer briefly.',
    }),
    // Neither a previous single-paper conversation nor this two-paper
    // response may become implicit input to a subsequent request.
    history: [],
    ephemeral: true,
  }
}
module.exports = { inspectPair, comparison }
