// A page link can only jump inside its source document. PDF actions, URLs,
// embedded files and JavaScript never cross this boundary.
const cache = new WeakMap()
export function boxFor(viewport, rect) {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) return
  const [x, y] = viewport.convertToViewportPoint(rect[0], rect[1])
  const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3])
  const left = Math.max(0, Math.min(x, x2))
  const top = Math.max(0, Math.min(y, y2))
  const right = Math.min(viewport.width, Math.max(x, x2))
  const bottom = Math.min(viewport.height, Math.max(y, y2))
  if (!(right > left && bottom > top)) return
  // Invalid links covering an entire page should not intercept reading.
  if ((right - left) * (bottom - top) > viewport.width * viewport.height * 0.25) return
  return { left, top, right, bottom }
}
async function linksFor(pdf, p, view) {
  let pages = cache.get(pdf)
  if (!pages) cache.set(pdf, (pages = new Map()))
  const num = p.pageNumber
  if (pages.has(num)) return pages.get(num)
  const data = p.getAnnotations({ intent: 'display' }).then(async (annotations) => {
    const output = []
    // Cache successful destinations only for this source page. Repeated
    // references share a target, never their annotation or hit box.
    const positions = new Map()
    for (const item of annotations) {
      if (
        item.subtype !== 'Link' ||
        !item.dest ||
        item.url ||
        item.unsafeUrl ||
        item.actions ||
        item.action
      )
        continue
      const box = boxFor(view, item.rect)
      if (!box) continue
      const known = positions.get(item.dest)
      if (known) {
        output.push({ ...box, ...known })
        continue
      }
      try {
        const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
        if (!Array.isArray(dest) || !dest.length) continue
        const page = Number.isSafeInteger(dest[0])
          ? dest[0] + 1
          : (pdf.cachedPageNumber?.(dest[0]) ?? (await pdf.getPageIndex(dest[0])) + 1)
        if (page < 1 || page > pdf.numPages || !Number.isSafeInteger(page)) continue
        const top =
          dest[1]?.name === 'XYZ' ? dest[3] : ['FitH', 'FitBH'].includes(dest[1]?.name) ? dest[2] : null
        if (typeof item.dest === 'string') positions.set(item.dest, { page, topPoint: top })
        output.push({ ...box, page, topPoint: top })
      } catch {
        /* Skip an individual malformed annotation. */
      }
    }
    return output
  })
  pages.set(num, data)
  if (pages.size > 32) pages.delete(pages.keys().next().value)
  return data
}
export async function mountLinks(pdf, p, view, session, navigate) {
  const links = await linksFor(pdf, p, view)
  if (session.closed || !links.length) return
  const surface = session.surface
  const jump = async (link) => {
    let y = 0
    if (Number.isFinite(link.topPoint)) {
      const target = await pdf.getPage(link.page).catch(() => null)
      if (target && !target.rotate) {
        const v = target.getViewport({ scale: 1 })
        y = Math.max(0, Math.min(1, v.convertToViewportPoint(0, link.topPoint)[1] / v.height - 0.04))
      }
    }
    if (!session.closed) navigate.current?.(link.page, y)
  }
  // Keep the PDF's hit order at overlaps and include both edges of
  // each annotation. Bound the extra references on unusually dense pages.
  const bandCount = 64
  const bands = links.length >= 32 && links.length <= 4096 ? new Map() : null
  const band = (y) => Math.floor((y / view.height) * bandCount)
  if (bands)
    for (const link of links) {
      for (let k = band(link.top); k <= band(link.bottom); k++) {
        if (!bands.has(k)) bands.set(k, [])
        bands.get(k).push(link)
      }
    }
  const at = (e) => {
    const r = surface.getBoundingClientRect()
    const x = ((e.clientX - r.x) * view.width) / r.width
    const y = ((e.clientY - r.y) * view.height) / r.height
    const near = bands ? bands.get(band(y)) : links
    return near?.find((l) => x >= l.left && y >= l.top && x <= l.right && y <= l.bottom)
  }
  const buttons = links.map((link, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pdf-jump'
    b.setAttribute(
      'aria-label',
      document.documentElement.lang === 'zh' ? '跳转到第 ' + link.page + ' 页' : 'Go to page ' + link.page,
    )
    b.dataset.target = link.page
    Object.assign(b.style, {
      top: link.top + 'px',
      left: link.left + 'px',
      width: link.right - link.left + 'px',
      height: link.bottom - link.top + 'px',
    })
    b.onclick = (e) => {
      e.stopPropagation()
      jump(link)
    }
    surface.append(b)
    return b
  })
  // Pointer hits pass through to the text layer. Even linked text remains selectable.
  let hover
  function highlight(link) {
    if (link === hover) return
    if (hover) buttons[links.indexOf(hover)].classList.remove('over')
    if (link) buttons[links.indexOf(link)].classList.add('over')
    surface.classList.toggle('over-link', !!link)
    hover = link
  }
  surface.addEventListener('pointermove', (e) => highlight(e.buttons ? null : at(e)))
  surface.addEventListener('pointerleave', () => highlight(null))
  surface.addEventListener('click', (e) => {
    if (!getSelection().isCollapsed || e.defaultPrevented || e.detail > 1) return
    const link = at(e)
    if (link) jump(link)
  })
}
