// Run only on a click, and only on the reader's current index of a cited page.
// A cell is located by its original block and character offset, never by
// guessing which occurrence of a repeated number the author intended.
import { readTable } from './table-evidence.js'
import { tags } from './vision-index.js'

export function tableTarget(question) {
  if (typeof question !== 'string') return
  const targets = tags(question.slice(0, 4096).normalize('NFKC'))
  const [tag] = targets
  if (targets.size === 1 && tag.startsWith('table')) return tag
}

export function tableAnchors(page, tag) {
  if (!tag || page?.ocrActive) return
  const table = readTable(page, tag)
  if (!table) return
  const starts = new Map()
  let pos = 0
  for (const block of page.blocks) {
    if (starts.has(block)) return
    starts.set(block, pos)
    pos += block.text.length + 1
  }
  const cells = new Map()
  for (const row of table.records) {
    // A reading-order text block may contain several cells. Conversely an
    // uncertainty may span several blocks. Confirm *every* word in PDF order.
    const actual = row.cells.flatMap((block) =>
      Array.from(block.text.matchAll(/\S+/g), (m) => ({
        word: m[0], start: starts.get(block) + m.index,
      })),
    )
    let i = 0
    for (const [col, value] of [row.label, ...row.values].entries()) {
      for (const word of value.split(/\s+/)) {
        const token = actual[i++]
        if (!token || token.word !== word) return
        if (col > 0 && /\d/.test(word)) {
          cells.set(token.start, {
            caption: table.caption, row: row.label, column: table.labels[col - 1], word,
          })
        }
      }
    }
    if (i !== actual.length) return
  }
  return cells
}
