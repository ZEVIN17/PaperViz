'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const preload = require('../scripts/desk-preloads.cjs')
const html = '<head>\n  <link rel="stylesheet" href="./app.css" />\n</head>\n<body></body>'
const edge = (path) => ({ kind: 'import-statement', path })
const entry = 'dist/app.js'
const a = 'dist/modules/a.js'
const b = 'dist/modules/b.js'

test('only static desk imports are linked once, including nested imports and cycles', () => {
  const links = preload(html, {
    outputs: {
      [entry]: {
        entryPoint: 'src/app.jsx',
        imports: [
          edge(b),
          { ...edge('dist/modules/ocr.js'), kind: 'dynamic-import' },
          { ...edge('dist/fonts/face.woff2'), kind: 'file-loader' },
          { ...edge('external'), external: true },
        ],
      },
      [b]: { imports: [edge(a), edge(a)] },
      [a]: { imports: [edge(b), edge(entry)] },
      'dist/fast-worker.js': { entryPoint: 'src/fast-worker.js', imports: [edge('worker-only')] },
    },
  })
  const added = ['a', 'b'].map((name) => '  <link rel="modulepreload" href="./modules/' + name + '.js" />')
  assert.equal(links, html.replace('</head>', added.join('\n') + '\n</head>'))
})

test('empty graphs preserve HTML and platform separators stay out of URLs', () => {
  assert.equal(preload(html, { outputs: { [entry]: { imports: [] } } }), html)
  const input = html.replaceAll('\n', '\r\n')
  const links = preload(input, {
    outputs: { 'dist\\app.js': { imports: [edge('dist\\modules\\a.js')] }, [a]: { imports: [] } },
  })
  assert.equal(
    links,
    input.replace('</head>', '  <link rel="modulepreload" href="./modules/a.js" />\r\n</head>'),
  )
})

test('missing files, foreign paths, extra entries and ambiguous templates fail the build', () => {
  const config = { outputs: { [entry]: { imports: [edge(a)] } } }
  assert.throws(() => preload(html, config), /Missing static output/)
  config.outputs[a] = { entryPoint: 'src/worker.js', imports: [] }
  assert.throws(() => preload(html, config), /Unexpected static module/)
  for (const path of ['dist/other.js', 'dist/modules/../worker.js', 'dist/modules/a".js']) {
    const outputs = { [entry]: { imports: [edge(path)] }, [path]: { imports: [] } }
    assert.throws(() => preload(html, { outputs }), /Unexpected static module/)
  }
  const empty = { outputs: { [entry]: { imports: [] } } }
  for (const template of ['', html + '\n</head>', '<link rel="modulepreload">' + html])
    assert.throws(() => preload(template, empty), /closing head/)
})
