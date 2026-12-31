// The small local decoder tends to merge short labels into a long paragraph
// and lose the next marker. Keep the paragraph whole, in its own request.
export function batchLimit(provider, model, lang) {
  if (provider === 'local' && model === 'qwen2.5:7b' && lang === 'zh') return 360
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
      const list = answer
        .trim()
        .split(/\r?\n/)
        .filter((line) => line.trim())
      if (
        list.length !== lines.length ||
        list.some(
          (line, i) =>
            !line.startsWith(tags[i] + ' ') || /(?:^|\s)@[A-Z](?=\s|$)|⟦PV|PV\d+⟧/.test(line.slice(2)),
        )
      )
        return ''
      return list.map((line, i) => labels[i] + ' ' + line.slice(2).trim()).join('\n')
    },
  }
}
