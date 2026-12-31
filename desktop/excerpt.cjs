'use strict'

// SQLite lower() folds only ASCII. Use the same matching and boundaries
// in the worker and when committing a quote after a possible OCR change.
const fold = (s) => (/[^\x00-\x7f]/.test(s) ? s.replace(/[A-Z]/g, (c) => c.toLowerCase()) : s.toLowerCase())

// Expand only the local comparison tray. Never enlarge the prompt of an
// assistant that was evaluated on the original excerpt window.
function before(s, start) {
  if (start <= 24) return 0
  const prefix = s.slice(start - 24, start)
  const boundary = prefix.match(/(?:[。！？；]|[.!?;]\s)[^。！？；.!?;]*$/u)
  if (boundary) return start - 24 + boundary.index + boundary[0].search(/[^。！？；.!?;\s]|$/u)
  const word = prefix.match(/\S+$/u)
  return word && word.index ? start - word[0].length : start
}
function after(s, end) {
  if (end + 40 >= s.length) return s.length
  const tail = s.slice(end, end + 40)
  const sentence = tail.match(/(?:[。！？]|[.!?](?=\s))[”’"')）】]*/u)
  if (sentence) return end + sentence.index + sentence[0].length
  const word = tail.search(/\s/)
  return word < 0 ? end : end + word
}

function locator(q, natural = false) {
  const phrase = fold(q)
  // For an ASCII literal, non-Unicode /i has the same case pairs as
  // SQLite lower(). Unicode mode would incorrectly match ſ or K.
  let locate = (s) => s.indexOf(phrase)
  if (/[a-z]/.test(phrase)) {
    if (phrase.length <= 1024 && /^[\x00-\x7f]+$/.test(phrase)) {
      const pattern = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      locate = (s) => s.search(pattern)
    } else locate = (s) => fold(s).indexOf(phrase)
  }
  return (body, blocks) => {
    let at = -1
    const block = blocks.findIndex((b) => typeof b.text === 'string' && (at = locate(b.text)) >= 0)
    const s = block < 0 ? body : blocks[block].text
    if (block < 0) at = locate(s)
    if (at < 0) return null
    let start = Math.max(0, at - 104)
    let end = at + q.length + 160
    if (natural) {
      start = before(s, start)
      end = after(s, end)
    }
    // A boundary may be in the middle of an astral character.
    if (start && /[\uDC00-\uDFFF]/.test(s[start])) start--
    if (end < s.length && /[\uDC00-\uDFFF]/.test(s[end])) end++
    return {
      block,
      left: (start ? '…' : '') + s.slice(start, at),
      match: s.slice(at, at + q.length),
      right: s.slice(at + q.length, end) + (end < s.length ? '…' : ''),
    }
  }
}
module.exports = { fold, locator }
