import { classify, keyOf, normalize } from './lens.js'

// Existing glossaries are free text. Use common one-line separators only
// for collision detection. Never reformat the user's lines.
const separator = /[·:：=→\t]|->|\s[–—-]\s/u
const invisible = /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u

export function glossaryKeys(text) {
  const keys = new Set()
  for (const line of text.split(/\r\n?|\n/)) {
    const key = normalize(line.split(separator, 1)[0])
    if (key) keys.add(keyOf(key))
  }
  return keys
}

export function suggestions(stars, glossary) {
  const used = glossaryKeys(glossary)
  const result = []
  for (const star of stars) {
    const text = normalize(star.text)
    if (text.length > 65 || invisible.test(text) || separator.test(text)) continue
    if (!['word', 'abbr', 'phrase'].includes(classify(text))) continue
    // A dictionary entry may offer multiple senses. Show only a short first
    // line as a draft. Do not silently crop a long translation into a term.
    const first = star.answer.split(/[\r\n]/u, 1)[0]
    const answer = first.length <= 160 && !invisible.test(first) ? normalize(first) : ''
    const key = keyOf(text)
    result.push({
      index: result.length,
      key,
      text,
      answer,
      title: star.title,
      used: used.has(key),
      search: [text, answer, star.title].join(' ').toLowerCase(),
    })
  }
  return result
}

export function appendTerms(glossary, selected) {
  const keys = glossaryKeys(glossary)
  const additions = []
  for (const { text, answer } of selected) {
    if (!text || text.length > 65 || invisible.test(text) || separator.test(text) || keys.has(keyOf(text)))
      return
    if (!answer.trim() || answer.length > 160 || invisible.test(answer)) return
    keys.add(keyOf(text))
    additions.push(text + ' · ' + answer.trim())
  }
  if (!additions.length) return
  const eol = glossary.includes('\r\n') ? '\r\n' : '\n'
  return glossary + (glossary && !/[\r\n]$/.test(glossary) ? eol : '') + additions.join(eol)
}
