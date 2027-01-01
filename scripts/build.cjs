const fs = require('node:fs'),
  path = require('node:path'),
  esbuild = require('esbuild')
const copy = (from, to) => fs.cpSync(from, 'dist/' + to, { recursive: true })
fs.rmSync('dist', { recursive: true, force: true })
fs.mkdirSync('dist')
copy('build/mark.svg', 'mark.svg')
for (const n of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'build/pdf.worker.min.mjs'])
  copy('node_modules/pdfjs-dist/' + n, path.basename(n))
for (const file of ['worker.min.js', 'worker.min.js.LICENSE.txt'])
  copy('node_modules/tesseract.js/dist/' + file, 'ocr/' + file)
// Keep the worker's entry URLs. Upstream's small loaders fetch the same WASM
// beside the worker, avoiding a multi-megabyte Base64 decode on first use.
for (const name of ['tesseract-core-lstm', 'tesseract-core-simd-lstm']) {
  const core = 'node_modules/tesseract.js-core/' + name
  copy(core + '.js', 'ocr/' + name + '.wasm.js')
  copy(core + '.wasm', 'ocr/' + name + '.wasm')
}
// Decode the bundled models once instead of running JS gunzip on each new OCR worker.
for (const lang of ['chi_sim', 'eng']) {
  const file = lang + '.traineddata'
  const packed = fs.readFileSync(
    'node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + file + '.gz',
  )
  fs.writeFileSync('dist/ocr/' + file, require('node:zlib').gunzipSync(packed))
}
let list = [
  '# Third-party notices / 第三方声明',
  '',
  'Electron and Chromium notices ship with the runtime. The reader uses these packages. See dist/licenses for the bundled license texts.',
  '',
]
for (let [pkg, version] of Object.entries(require('../package.json').devDependencies).concat([
  ...[
    '@mixmark-io/domino',
    'tesseract.js-core',
    'scheduler',
    'regenerator-runtime',
    'pako',
    '@pdf-lib/standard-fonts',
    '@pdf-lib/upng',
  ].map((name) => [name, JSON.parse(fs.readFileSync('node_modules/' + name + '/package.json')).version]),
])) {
  if (
    ['electron-builder', 'prettier', 'playwright', 'esbuild', 'png-to-ico', '@resvg/resvg-js'].includes(pkg)
  )
    continue
  const dir = 'node_modules/' + pkg + '/',
    info = JSON.parse(fs.readFileSync(dir + 'package.json'))
  list.push('- ' + pkg + ' ' + version + ' · ' + info.license)
  for (let f of fs.readdirSync(dir).filter((s) => /^(license|ofl|notice)/i.test(s)))
    copy(dir + f, 'licenses/' + pkg.replace('/', '-') + '-' + f + '.txt')
}
list.push(
  '',
  '- Material Symbols Outlined · g_translate converted to SVG · Copyright 2025 Google LLC · Apache-2.0',
  '',
  'Offline English–Chinese dictionary / 离线英中词典',
  '',
  'Adapted from Daniel Gregorini and koreader-dicts contributors, Chinese Open Wordnet, English and Chinese Wiktionary, CMUdict and PaperViz research terms. CC BY-SA 4.0 with the respective upstream notices and licenses. See [credits and changes / 来源、修改与许可](desktop/lexicon-data/NOTICE.txt).',
)
copy('desktop/lexicon-data/NOTICE.txt', 'licenses/lexicon-NOTICE.txt')
fs.writeFileSync(
  'THIRD_PARTY.md',
  list.join('\n') +
    '\n\nOCR redistribution includes the unpacked eng and chi_sim traineddata from @tesseract.js-data (4.0.0_best_int). The package declarations above describe the npm wrappers. Only the data files are copied. See [upstream language data](https://github.com/tesseract-ocr/tessdata_best) and the accompanying Apache 2.0 license. LXGW WenKai glyphs are OFL-1.1. The webfont packaging is MIT. The PDF.js CMaps, WASM, ICC profiles and fallback fonts retain their own notices in their respective resource folders.\n\nSample paper and data are original, dedicated to the public domain under CC0-1.0. Fonts are distributed under the accompanying OFL licenses. No PyMuPDF, BabelDOC, or pdf2zh binaries or model weights are bundled.\n',
)
copy('build/oss', 'licenses')
copy('node_modules/pdf-oxide-wasm/web/pdf_oxide_bg.wasm', 'pdf_oxide_bg.wasm')
const { metafile } = esbuild.buildSync({
  metafile: true,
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
})

const preloadDesk = require('./desk-preloads.cjs')
const index = fs.readFileSync('src/index.html', 'utf8')
fs.writeFileSync('dist/index.html', preloadDesk(index, metafile))

// Reuse the editor's Markdown converter in the isolated background worker.
esbuild.buildSync({
  entryPoints: ['turndown'],
  platform: 'node',
  target: 'node24',
  bundle: true,
  minify: true,
  outfile: 'dist/note-markdown.cjs',
  legalComments: 'external',
})
