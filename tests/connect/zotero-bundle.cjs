'use strict'
// In-memory byte accounting only. Use the actual desktop entry points and
// include all static script imports, even chunks shared with lazy features.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '../..')
const entry = 'src/zotero-settings.jsx'
// Recreate the discarded split, with an otherwise identical async path in
// both arms. No generated modules or modified sources reach the disk.
const body = fs
  .readFileSync(path.join(root, entry), 'utf8')
  .replace("import Detail from './zotero-detail'\n", '')
  .replace('    [row, detail] = useState(null)', '$&\n  const [Detail, loadDetail] = useState(null)')
  .replace(
    "      const item = await call('connect.zoteroDetail', { paper: id })",
    `      // Resolve the bundled panel alongside local metadata. Keep the
      // current search in place until both are available.
      const [item, panel] = await Promise.all([
        call('connect.zoteroDetail', { paper: id }),
        import('./zotero-detail'),
      ])`,
  )
  .replace('      selected.current = id', '      loadDetail(() => panel.default)\n$&')
const dynamic = "import('./zotero-detail')"
assert(body.includes(dynamic))
async function measure(eager) {
  const { metafile } = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/app.jsx', 'src/fast-worker.js'],
    bundle: true,
    outdir: 'dist',
    target: 'chrome136',
    loader: { '.woff2': 'file', '.svg': 'file' },
    assetNames: 'fonts/[name]-[hash]',
    format: 'esm',
    splitting: true,
    chunkNames: 'modules/[name]-[hash]',
    minify: true,
    legalComments: 'external',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'compare-imports',
        setup(build) {
          build.onLoad({ filter: /[\\/]src[\\/]zotero-settings\.jsx$/ }, () => ({
            loader: 'jsx',
            contents: eager
              ? "import Preview from './zotero-detail'\n" +
                body.replace(dynamic, 'Promise.resolve({default: Preview})')
              : body,
          }))
        },
      },
    ],
  })
  const graph = metafile.outputs
  const active = new Set()
  let initial = 0,
    references = 0,
    all = 0
  function include(file) {
    if (active.has(file)) return
    const asset = graph[file]
    active.add(file)
    initial += asset.bytes
    for (const [name, part] of Object.entries(asset.inputs))
      if (name.startsWith('src/zotero-')) references += part.bytesInOutput
    for (const edge of asset.imports) if (edge.kind === 'import-statement') include(edge.path)
  }
  include('dist/app.js')
  for (const [name, item] of Object.entries(graph)) if (name.endsWith('.js')) all += item.bytes
  return {
    startupScripts: [...active],
    startupBytes: initial,
    startupZoteroBytes: references,
    allScriptBytes: all,
    styleBytes: graph['dist/app.css'].bytes,
  }
}
async function run() {
  const report = {
    date: new Date(),
    esbuild: esbuild.version,
    entrySHA256: createHash('sha256').update(body).digest('hex'),
    units: 'Minified JS on disk, excluding license files and CSS. No timing claim.',
    static: await measure(true),
    onDemand: await measure(false),
  }
  assert.equal(report.static.styleBytes, report.onDemand.styleBytes)
  assert(report.static.startupZoteroBytes > report.onDemand.startupZoteroBytes)
  report.saved = report.static.startupBytes - report.onDemand.startupBytes
  report.extra = report.onDemand.allScriptBytes - report.static.allScriptBytes
  console.log(JSON.stringify(report, null, 2))
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
