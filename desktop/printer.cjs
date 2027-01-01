'use strict'

// A view can wait for one export only while empty. Never return a document,
// its URL or its navigation history to the waiting slot.
function createPrinter({ WebContentsView, session }) {
  const live = new Set()
  const failed = () => Error('PDF 导出失败，请重试 · PDF export failed. Try again.')
  let pending,
    isolated,
    stopped = false
  function create() {
    if (stopped) throw failed()
    if (!isolated) {
      const partition = session.fromPartition('pv-print', { cache: false })
      partition.setPermissionCheckHandler(() => false)
      partition.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
      partition.webRequest.onBeforeRequest((request, respond) =>
        respond({ cancel: !/^(?:data:|about:blank$)/.test(request.url) }),
      )
      isolated = partition
    }
    const view = new WebContentsView({
      webPreferences: {
        session: isolated,
        sandbox: true,
        javascript: false,
        nodeIntegration: false,
        contextIsolation: true,
        spellcheck: false,
      },
    })
    const contents = view.webContents
    const slot = { view, contents, ended: Promise.withResolvers() }
    live.add(slot)
    slot.end = () => release(slot)
    contents.once('destroyed', slot.end)
    contents.once('render-process-gone', slot.end)
    try {
      view.setBounds({ x: 0, y: 0, width: 800, height: 600 })
      contents.setWindowOpenHandler(() => ({ action: 'deny' }))
      contents.on('will-frame-navigate', (event) => event.preventDefault())
      return slot
    } catch (error) {
      release(slot)
      throw error
    }
  }
  function release(slot) {
    if (!live.delete(slot)) return
    if (pending === slot) pending = undefined
    clearTimeout(slot.timer)
    slot.ended.resolve()
    const { contents } = slot
    contents.off('destroyed', slot.end)
    contents.off('render-process-gone', slot.end)
    if (!contents.isDestroyed()) contents.close()
  }
  function discard(owner) {
    if (pending && (!owner || pending.owner === owner)) release(pending)
  }
  function shutdown() {
    stopped = true
    for (const slot of live) release(slot)
  }
  // A lost renderer may not settle its load or print promise. Also check
  // before every native call in case shutdown ran between await points.
  async function run(slot, start) {
    if (!live.has(slot)) throw failed()
    const result = await Promise.race([slot.ended.promise, start(slot.contents)])
    if (!live.has(slot)) throw failed()
    return result
  }
  async function warm(slot) {
    try {
      await run(slot, (contents) => contents.loadURL('about:blank'))
      return true
    } catch {
      release(slot)
      return false
    }
  }
  function prepare(owner) {
    if (stopped || !['note', 'edition'].includes(owner) || pending) return
    const slot = create()
    slot.owner = owner
    pending = slot
    slot.timer = setTimeout(release, 3000, slot)
    slot.ready = warm(slot)
  }
  async function acquire() {
    // Claim before the first await. A second request must get its own view.
    const slot = pending
    pending = undefined
    if (slot && (await slot.ready) && live.has(slot)) {
      clearTimeout(slot.timer)
      const { contents } = slot
      if (!contents.isDestroyed() && !contents.isCrashed() && contents.getURL() === 'about:blank')
        return slot
      release(slot)
    }
    return create()
  }
  async function print(html) {
    const slot = await acquire()
    try {
      await run(slot, (contents) =>
        contents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(header + html)),
      )
      return await run(slot, (contents) =>
        contents.printToPDF({
          printBackground: true,
          preferCSSPageSize: true,
          generateTaggedPDF: true,
        }),
      )
    } catch (error) {
      // Chromium can include the entire document URL in navigation errors.
      if (error instanceof URIError) throw error
      throw failed()
    } finally {
      release(slot)
    }
  }
  return { prepare, discard, print, shutdown }
}

// Otherwise Chromium uses the entire data: URL as the PDF metadata title.
const header =
  '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';img-src data:"><title>PaperViz</title><style>@page{size:A4;margin:18mm}body{font:14px/1.72 Georgia,serif;color:#292929;overflow-wrap:anywhere}img{max-width:100%;max-height:210mm}blockquote{padding-left:12px;border-left:2px solid #ad6131}article{break-before:page}article:first-child{break-before:auto}a{color:#92411e}</style>'
module.exports = { createPrinter }
