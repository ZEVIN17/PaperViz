import { cropURL, frameFor } from './vision-index.js'

// The loader belongs to one open PDF. Only the last requested page stays
// reachable here. The visible item keeps its own canvas until the next commit.
export function createPreviewLoader({ render, geometry, crop = cropURL, decode = decodeImage }) {
  let last
  function clear() {
    last?.controller.abort()
    last = undefined
  }
  async function pageFor(page) {
    if (!last || last.page !== page) {
      clear()
      const controller = new AbortController()
      const promise = Promise.all([render(page, controller.signal), geometry(page)]).then(
        ([canvas, lines]) => ({
          canvas,
          lines,
          images: new Map(),
          bytes: 0,
        }),
      )
      last = { page, promise, controller }
      promise.catch(() => {
        if (last?.promise === promise) clear()
      })
    }
    return last.promise
  }

  async function load(source, current) {
    const page = await pageFor(source.page)
    if (!current()) return
    const { canvas, lines, images } = page
    const area = frameFor(source, lines)
    const key = JSON.stringify(area)
    let image = images.get(key)
    if (!image) {
      image = area ? crop(canvas, area) : canvas.toDataURL('image/png')
      await decode(image)
      if (!current()) return
      // Bound cached PNG strings, including when many small labels share a page.
      if (image.length <= 6 * 1024 * 1024) {
        while (images.size && (images.size >= 6 || page.bytes + image.length > 6 * 1024 * 1024)) {
          const oldest = images.keys().next().value
          page.bytes -= images.get(oldest).length
          images.delete(oldest)
        }
        images.set(key, image)
        page.bytes += image.length
      }
    }
    return { ...source, canvas, lines, area, image }
  }
  return { load, clear }
}

async function decodeImage(url) {
  const img = new Image()
  img.src = url
  await img.decode()
}
