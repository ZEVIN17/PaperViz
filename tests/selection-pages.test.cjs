'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

test('a PDF selection carries independent page-local excerpts through a saved draft and a note', async () => {
  const { selectedText, selectionPages, multiPageText } = await import('../src/selection-pages.js')
  const { quoteHTML } = await import('../src/note-quote.js')
  const spans = [
    { page: 3, text: '  效应' },
    { page: 3, text: '🧪 ' },
    { page: 4, text: '[p. 12]' },
    { page: 4, text: ' is a string  ' },
  ]
  const s = JSON.parse(
    JSON.stringify({
      ...selectedText(spans),
      page: 3,
      rects: [
        { page: 3, y: 0.8 },
        { page: 4, y: 0.12 },
      ],
    }),
  )
  assert.equal(
    s.text,
    spans
      .map((s) => s.text)
      .join('')
      .trim(),
  )
  const pages = selectionPages(s, 18)
  assert.deepEqual(pages, [3, 4])
  assert.equal(multiPageText(s, pages, 'en'), '[p. 3] 效应🧪\n[p. 4] [p. 12] is a string')
  const links = []
  const html = quoteHTML(
    'a',
    s,
    (s) => s,
    (_, link) => {
      links.push(link)
      return 'link'
    },
  )
  assert.deepEqual(links, [
    { page: 3, source: '效应🧪' },
    { page: 4, source: '[p. 12] is a string' },
  ])
  assert.match(html, /data-page="4" data-y="0.12"/)
  assert.equal(links.length, 2)
})

test('legacy rectangles indicate coverage without inferring page breaks, synthetic figure text stays labeled', async () => {
  const { multiPageText, selectionPages } = await import('../src/selection-pages.js')
  const old = {
    page: 1,
    sourcePages: [1],
    rects: [{ page: 1 }, { page: 2 }, { page: 2 }, { page: 99 }, null],
    text: 'body',
  }
  const pages = selectionPages(old, 3)
  assert.deepEqual(pages, [1, 2])
  for (const pageBreaks of [undefined, [-1], [1.5], [12], []])
    assert.equal(
      multiPageText({ ...old, sourcePages: pages, pageBreaks }, pages, 'en'),
      '[pp. 1, 2 · page boundaries unavailable] body',
    )
  const figure = {
    ...old,
    sourcePages: [1, 3],
    image: 'fixture',
    text: '[p. 1] Figure 2\n[p. 3] explanation',
  }
  assert.deepEqual(selectionPages(figure, 3), [1, 3])
  assert.equal(multiPageText(figure, figure.sourcePages, 'zh'), figure.text)
})
