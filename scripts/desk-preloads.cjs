'use strict'
// Follow only the static imports of the desk entry. A second entry point
// (worker, export or OCR) must never become an eager preload by accident.
module.exports = function preloadDesk(html, { outputs }) {
  const local = (path) => path.replaceAll('\\', '/')
  const files = new Map(Object.entries(outputs).map(([path, data]) => [local(path), data]))
  const entry = 'dist/app.js'
  const seen = new Set()
  const todo = [entry]
  while (todo.length) {
    const file = todo.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const output = files.get(file)
    if (!output) throw Error('Missing static output ' + file)
    if (file !== entry && (output.entryPoint || !/^dist\/modules\/[\w.-]+\.js$/.test(file)))
      throw Error('Unexpected static module ' + file)
    for (const edge of output.imports)
      if (edge.kind === 'import-statement' && !edge.external) todo.push(local(edge.path))
  }
  seen.delete(entry)
  const end = /^([ \t]*)<\/head>/gim
  const [head, extra] = html.matchAll(end)
  if (!head || extra || /<link\b[^>]*\bmodulepreload\b/i.test(html))
    throw Error('Expected one closing head tag and no existing module preloads')
  if (!seen.size) return html
  const lines = [...seen].sort().map((file) => {
    const url = './' + file.slice('dist/'.length)
    return head[1] + '  <link rel="modulepreload" href="' + url + '" />'
  })
  const newline = html.includes('\r\n') ? '\r\n' : '\n'
  return html.replace(end, (closing) => lines.join(newline) + newline + closing)
}
