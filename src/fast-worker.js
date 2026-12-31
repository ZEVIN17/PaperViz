import init, { WasmPdfDocument } from 'pdf-oxide-wasm'
// Load the metadata reader while the browser compiles the WASM parser.
const startup = Promise.withResolvers()
const ready = Promise.all([
  startup.promise.then((module) =>
    init({ module_or_path: module || new URL('pdf_oxide_bg.wasm', self.location.href) }),
  ),
  import('./fast-pages.js'),
])
self.onmessage = async ({ data }) => {
  if (data === null || data instanceof WebAssembly.Module) return startup.resolve(data)
  try {
    const [, { fastPages }] = await ready
    self.postMessage(await fastPages(data, WasmPdfDocument))
  } catch {
    self.postMessage(null)
  }
}
