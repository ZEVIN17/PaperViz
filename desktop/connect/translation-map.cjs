'use strict'
const { standaloneReading } = require('../measurement.cjs')

function eligible(data, route) {
  return (
    route.provider === 'codex' &&
    (route.model === 'gpt-6-luna' || route.model === 'gpt-6.1-terra') &&
    data.lang === 'zh' &&
    !data.image &&
    !data.lens &&
    typeof data.text === 'string'
  )
}

// A model can repeat a failed map even after a split asks for plain
// text. Do not file the whole wrapper as a single translated passage.
// Leave literal source code and ordinary requests untouched.
function repairText(data, route, answer) {
  if (data.passages !== 0 || !eligible(data, route) || typeof answer !== 'string' || !answer.includes('{'))
    return answer
  const wrapper = /^\s*\{\s*"[A-N]"\s*:/u
  if (wrapper.test(answer) && !/[{}]/u.test(data.text)) return ''
  if (!data.text.startsWith('⟦PV1⟧')) return answer

  // Keep the labels intact. The batch reader can retain every good sibling
  // and retry just the empty row. It rejects shuffled or missing labels.
  const tag = /(⟦PV\d+⟧)/u
  const source = data.text.split(tag)
  const rows = answer.split(tag)
  if (source.length !== rows.length || rows.some((s, i) => i % 2 && s !== source[i])) return answer
  for (let i = 2; i < rows.length; i += 2) {
    if (wrapper.test(rows[i]) && !/[{}]/u.test(source[i])) rows[i] = '\n'
  }
  return rows.join('')
}

// Use a compact, keyed JSON object only on the routes measured with this
// transport. Keep single passages, selections, repairs and TeX on plain text.
function translationMap(data, route) {
  const { passages, text } = data
  if (
    !eligible(data, route) ||
    !Number.isInteger(passages) ||
    passages < 2 ||
    passages > 14 ||
    /[\\\r\p{Zl}\p{Zp}]/u.test(text)
  )
    return
  const lines = text.split('\n')
  if (lines.length !== passages) return
  const source = {}
  const keys = []
  for (const [i, line] of lines.entries()) {
    const label = '⟦PV' + (i + 1) + '⟧ '
    const passage = line.slice(label.length)
    if (!line.startsWith(label) || !passage.trim() || /[⟦⟧]/u.test(passage)) return
    const key = String.fromCharCode(65 + i)
    keys.push(key)
    source[key] = passage
  }
  return {
    source,
    exactMeasurements: route.model === 'gpt-6.1-terra' || Object.values(source).some(standaloneReading),
    restore(answer) {
      if (typeof answer !== 'string') return ''
      let values
      try {
        values = JSON.parse(answer)
      } catch {
        return ''
      }
      if (!values || typeof values !== 'object' || Array.isArray(values)) return ''
      const returned = Object.keys(values)
      if (returned.length !== passages || returned.some((key, i) => key !== keys[i])) return ''
      // JSON.parse collapses duplicate keys. A flat string map must have
      // exactly two string tokens per passage, including escaped quotes.
      if (answer.match(/"(?:\\.|[^"\\])*"/gu)?.length !== passages * 2) return ''
      const rows = []
      for (const [i, key] of keys.entries()) {
        const value = values[key]
        if (
          typeof value !== 'string' ||
          !value.trim() ||
          !value.isWellFormed() ||
          /[⟦⟧\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
        )
          return ''
        rows.push('⟦PV' + (i + 1) + '⟧ ' + value)
      }
      return rows.join('\n')
    },
  }
}
module.exports = { translationMap, repairText }
