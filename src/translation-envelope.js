// The small local decoder tends to merge short labels into a long paragraph
// and lose the next marker. Keep the paragraph whole, in its own request.
export function batchLimit(provider, model, lang) {
  if (provider === 'local' && model === 'qwen2.5:7b' && lang === 'zh') return 360
}

// A local-only repair hint, never model text. The decoder can close a
// two-line quote on A, return an empty B marker and repeat that failure
// when the same two lines become the first half of a smaller request.
export const joinedQuote = Symbol('joined quote')

function mergedQuote(lines, list, tags, labels) {
  if (lines.length !== list.length || (lines.length !== 3 && lines.length !== 4)) return false
  if (list[1] !== '@B' || !list[0].startsWith('@A ')) return false
  const first = lines[0].slice(labels[0].length + 1).trim()
  const second = lines[1].slice(labels[1].length + 1).trim()
  if (!/^["“][^"“”]+$/u.test(first) || !/^\p{Ll}[^"“”]*["”]$/u.test(second)) return false
  if (second.at(-1) !== (first[0] === '“' ? '”' : '"')) return false
  if (!/^(?:“[^"“”]+”|"[^"“”]+")$/u.test(list[0].slice(3).trim())) return false
  return list.every((line, i) => {
    if (i === 1) return true
    const body = line.slice(3).trim()
    return line.startsWith(tags[i] + ' ') && body && !/[@⟦⟧]/u.test(body)
  })
}

// Only use the compact line transport with the tested Chinese local model.
// Titles and mastheads showed context bleed, so keep their original prompt.
// Every accepted line must regain its exact application-level label.
export function compactPassages(text, model, lang) {
  if (model !== 'qwen2.5:7b' || lang !== 'zh' || !text.startsWith('⟦PV1⟧ ') || /@|\r/.test(text)) return
  const lines = text.split('\n')
  if (lines.length < 2 || lines.length > 14) return
  const labels = lines.map((_, i) => '⟦PV' + (i + 1) + '⟧')
  const tags = lines.map((_, i) => '@' + String.fromCharCode(65 + i))
  for (const [i, line] of lines.entries()) {
    const source = line.slice(labels[i].length + 1)
    if (!line.startsWith(labels[i] + ' ') || /[⟦⟧]/.test(source)) return
    if (/^(?:(?:[A-Z] ){4,}|abstract\b|摘要|[^.!?:。！？：]{2,60}[:：]\s)/i.test(source)) return
  }
  return {
    text: lines.map((line, i) => tags[i] + line.slice(labels[i].length)).join('\n'),
    restore(answer) {
      // A local decoder can copy a JSON newline escape between intact
      // labels. Never decode escapes inside the text or in code samples.
      const escaped = !text.includes('\\') && answer.includes('\\n@')
      const value = escaped ? answer.replace(/(?<!\\)(?:\\r)?\\n(?=@[A-Z] )/gu, '\n') : answer
      const list = value
        .trim()
        .split(/\r?\n/)
        .filter((line) => line.trim())
      if (!escaped && list[1] === '@B' && mergedQuote(lines, list, tags, labels)) return joinedQuote
      if (
        list.length !== lines.length ||
        list.some((line, i) => {
          const body = line.slice(2)
          return (
            !line.startsWith(tags[i] + ' ') ||
            (escaped && (!body.trim() || /[\\@]/u.test(body))) ||
            /(?:^|\s)@[A-Z](?=\s|$)|⟦PV|PV\d+⟧/.test(body)
          )
        })
      )
        return ''
      return list.map((line, i) => labels[i] + ' ' + line.slice(2).trim()).join('\n')
    },
  }
}
