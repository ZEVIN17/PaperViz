// Keep each translation linked to its own source block. A single line of short
// spans is ambiguous (e.g. a footer). Require repeated column geometry.
export function tableRuns(blocks) {
  const runs = new Map()
  const short = (b) =>
    b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.text?.trim() && b.text.length <= 64
  const rows = []
  for (let i = 0; i < blocks.length;) {
    const start = i++,
      b = blocks[start]
    if (!short(b)) continue
    while (
      short(blocks[i]) &&
      blocks[i].page === b.page &&
      Math.abs(blocks[i].y - b.y) < 0.0035 &&
      blocks[i].x - blocks[i - 1].x > 0.019
    )
      i++
    if (i - start >= 3) rows.push({ start, cols: i - start })
  }
  for (let r = 0; r < rows.length;) {
    const { start, cols } = rows[r++]
    let end = start + cols
    while (rows[r]?.start === end && rows[r].cols === cols) {
      const gap = blocks[end].y - blocks[end - cols].y
      if (
        blocks[end].page !== blocks[start].page ||
        gap < 0.006 ||
        gap > 0.085 ||
        !blocks.slice(end, end + cols).every((b, j) => Math.abs(b.x - blocks[start + j].x) < 0.023)
      )
        break
      end += cols
      r++
    }
    if (end > start + cols) runs.set(start, { cols, end })
  }
  return runs
}
export function readingGroups(items) {
  const runs = tableRuns(items),
    groups = []
  for (let i = 0; i < items.length;) {
    const run = runs.get(i)
    if (run) {
      groups.push({ cols: run.cols, cells: items.slice(i, run.end), index: i })
      i = run.end
    } else groups.push({ item: items[i], index: i++ })
  }
  return groups
}

// A diagram may encode each arrowhead as a text operator. Only treat it as
// artwork when two or more rows share label and arrow positions and a
// figure caption immediately follows. The original vectors stay at left.
export function figureKeys(blocks) {
  const keys = new Map()
  for (let i=0;i<blocks.length;i++) {
    if (!/^(?:fig(?:ure)?\.?|图)\s*\d+/i.test(blocks[i].text)) continue
    const rows=[]
    let end=i
    while(end>=3) {
      const [label,a,b]=blocks.slice(end-3,end)
      if (!label.text.trim() || label.text.length>45 || !/\p{L}/u.test(label.text) ||
        ![a,b].every(v=>/^(?:>|→)$/.test(v.text)&&Math.abs(v.y-label.y)<.015) ||
        ![label,a,b].every(v=>v.page===blocks[i].page) ||
        !(a.x-label.x>.06 && b.x-a.x>.06) ||
        !(blocks[end].y>label.y && blocks[end].y-label.y<.2)) break
      if(rows.length && [label,a,b].some((v,j)=>Math.abs(v.x-blocks[end+j].x)>.025)) break
      end-=3
      rows.unshift(end)
    }
    if(rows.length>=2)keys.set(end,{end:i,rows})
  }
  return keys
}
