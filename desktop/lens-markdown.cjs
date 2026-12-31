'use strict'
const { sliceText } = require('./slice-text.cjs')
function answerText(entry, t = (_, en) => en) {
  if (!entry.answer) return ''
  const label =
    entry.from === 'ai'
      ? t('AI 译文 · ', 'AI translation · ')
      : entry.from === 'page'
        ? t('本篇译文 · ', 'Paper translation · ')
        : ''
  return label + entry.answer
}
const esc = (s) =>
  String(s)
    .replace(/[\\\x60*_[\]<>#|!~$()]/g, '\\$&')
    .replace(/\r?\n/g, ' ')

function heading(title) {
  return '# ' + esc(title) + '\n\n'
}
function entry(r, t) {
  const link =
    r.found === false
      ? ''
      : ' · [' +
        esc(r.title || 'p.') +
        ' ' +
        r.page +
        '](paperviz://open/' +
        r.paper +
        '?page=' +
        r.page +
        '&text=' +
        encodeURIComponent(sliceText(r.source || r.text, 0, 180))
          .replaceAll('(', '%28')
          .replaceAll(')', '%29') +
        ')'
  return (
    '**' +
    esc(r.text) +
    '**' +
    link +
    '\n\n' +
    esc(answerText(r, t)) +
    (r.explanation ? '\n\nAI · ' + esc(r.explanation) : '')
  )
}
const separator = '\n\n---\n\n'
function markdown(items, title, t) {
  return heading(title) + items.map((r) => entry(r, t)).join(separator) + '\n'
}
module.exports = { answerText, markdown, heading, entry, separator }
