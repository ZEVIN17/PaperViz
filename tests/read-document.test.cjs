'use strict'
const { handoff, readDocument } = require('../src/read-document.js')
const test = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
function testbed() {
  const calls = [],
    closed = []
  function request(op, { id }) {
    calls.push([op, id])
    return Promise.resolve(
      op === 'read' ? Buffer.from('checked original for ' + id) : op === 'pages' ? [] : {},
    )
  }
  async function parse(bytes, password) {
    const name = Buffer.from(bytes).toString()
    calls.push(['parse', name, password])
    if (password === 'incorrect') throw Error('Wrong password')
    return {
      name,
      loadingTask: {
        async destroy() {
          closed.push(name)
        },
      },
    }
  }
  return { request, parse, calls, closed, live: () => true }
}
test('one ticket owns a single use, even for two openings of identical content', async () => {
  const { request, parse, live, calls } = testbed(),
    ticket = { id: 'one' }
  const bytes = Buffer.from('committed bytes')
  handoff(ticket, bytes)
  assert.equal(
    (await readDocument({ ...ticket }, '', request, parse, live)).doc.name,
    'checked original for one',
  )
  assert.equal((await readDocument(ticket, '', request, parse, live)).doc.name, 'committed bytes')
  assert.equal((await readDocument(ticket, '', request, parse, live)).doc.name, 'checked original for one')
  assert.equal(calls.filter(([op]) => op === 'read').length, 2)
})
test('parser work overlaps pending page and annotation reads, password failure always rechecks disk', async () => {
  const { request, parse, live, calls } = testbed(),
    ticket = { id: 'protected' }
  handoff(ticket, Buffer.from('import'))
  await assert.rejects(readDocument(ticket, 'incorrect', request, parse, live), /password/)
  const wait = Promise.withResolvers()
  const job = readDocument(
    ticket,
    'right',
    (op, data) => (op === 'pages' ? wait.promise : request(op, data)),
    parse,
    live,
  )
  await tick()
  assert.deepEqual(calls.at(-1), ['parse', 'checked original for protected', 'right'])
  wait.resolve([{ num: 1 }])
  assert.deepEqual((await job).pages, [{ num: 1 }])
})
test('failed records release an early or late document exactly once', async () => {
  for (const order of ['early', 'late']) {
    const { request, parse, live, closed } = testbed(),
      ticket = { id: order }
    const waiting = Promise.withResolvers(),
      error = Promise.withResolvers()
    const job = readDocument(
      ticket,
      '',
      (op, d) => (op === 'records' ? error.promise : request(op, d)),
      () => waiting.promise,
      live,
    )
    await tick()
    const finish = () => waiting.resolve(parse(Buffer.from(order)))
    if (order === 'early') await finish()
    await tick()
    error.reject(Error('Database locked'))
    await assert.rejects(job, /locked/)
    if (order === 'late') await finish()
    await tick()
    assert.deepEqual(closed, [order])
  }
})
test('leaving before a slow file read does not start a new PDF.js task', async () => {
  const { request, parse, calls } = testbed()
  let active = true
  const waiting = Promise.withResolvers()
  const job = readDocument(
    { id: 'left' },
    '',
    (op, d) => (op === 'read' ? waiting.promise : request(op, d)),
    parse,
    () => active,
  )
  active = false
  waiting.resolve(Buffer.from('unused'))
  assert.equal(await job, undefined)
  assert(!calls.some(([op]) => op === 'parse'))
})

test('legacy positions and cached page counts cannot change the PDF extent or redirect an invalid jump', () => {
  const { readerView, cachedPages } = require('../src/read-document.js')
  const { pageWindow } = require('../src/page-window.js')
  const slots = Array.from({ length: 5 }, (_, i) => ({ top: i * 880, h: 840 }))
  for (const page of ['page 3', 1.5, 51, 0, false]) {
    const view = readerView({ page, history: {}, panel: 'undefined', zoom: '2', offset: 0.88 }, null, 5)
    assert.equal(view.unavailable, true)
    assert.deepEqual([view.page, view.offset, view.panel, view.zoom, view.history], [1, 0, '', 1, []])
    assert(slots[view.page - 1])
    pageWindow(slots, view.page, 720, view.history.at(-1)?.page)
  }
  const saved = {
    page: '4',
    offset: 0.65,
    panel: 'chat',
    zoom: 1.5,
    split: 0.61,
    history: [{ page: 2, offset: 0.1 }, null, { page: 6 }, { page: 3, offset: -5 }],
  }
  const broken = readerView(saved, { page: 7 }, 5)
  assert.deepEqual(broken, {
    page: 4,
    offset: 0.65,
    unavailable: true,
    panel: 'chat',
    zoom: 1.5,
    split: 0.61,
    history: [
      { page: 2, offset: 0.1 },
      { page: 3, offset: 0 },
    ],
  })
  const explicit = readerView(saved, { page: 2, notebook: {} }, 5)
  assert.deepEqual(
    [explicit.page, explicit.offset, explicit.panel, explicit.unavailable],
    [2, 0, 'note', false],
  )
  const cached = cachedPages(5, [{ num: 12 }, { num: 0 }, { num: 1.5 }, null, { num: 3, body: 'valid' }])
  assert.deepEqual(cached, [null, null, { num: 3, body: 'valid' }, null, null])
})
