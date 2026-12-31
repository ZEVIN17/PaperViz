'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { allFailed, retainFailed, forgetFailed, recoveryScope, watchFailures } = require('../src/entries.js')
const { recoveryContent } = require('../src/emergency-export.js')
test('Emergency export can rescue an orphaned note and a pending chat without leaking other libraries or bindings', async (t) => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const memory = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return memory.size
      },
      key: (n) => [...memory.keys()][n],
      getItem: (k) => memory.get(k),
      setItem: (k, v) => {
        if (v.includes('quota-failure')) throw Error('Disk full')
        memory.set(k, v)
      },
      removeItem: (k) => memory.delete(k),
    },
  })
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else delete globalThis.localStorage
  })
  const a = await recoveryScope('first'),
    b = await recoveryScope('second')
  const owner = 'f'.repeat(64),
    origin = '0'.repeat(64)
  const note = {
    id: '1',
    title: 'Archived source',
    owner,
    html: '<p>Unpublished observation</p>',
    topic: 'Workflow',
    stamp: 'ignore-stamp',
  }
  const image = 'data:image/png;base64,AQAA'
  const record = {
    id: '1',
    owner,
    draft: 'quota-failure',
    selection: { text: 'an excerpt', image, accessToken: 'ignore-token' },
    compare: { paper: origin, page: 5, text: 'different method' },
    route: 'ignore-route',
    preference: { binding: 'ignore-binding' },
    threadId: 'ignore-id',
    messages: [
      {
        role: 'user',
        content: 'why?',
        request: 'ignore-request',
        evidence: { image: 'https://ignore.net/test', page: 4 },
      },
      { role: 'assistant', content: 'uncertain', partial: true, model: 'ignore-provider' },
    ],
  }
  const counts = []
  const clear = watchFailures((root) => {
    if (root === a) counts.push(allFailed(a).length)
  })
  t.after(clear)
  retainFailed(a, 'note', origin, note)
  retainFailed(b, 'note', owner, { ...note, title: 'ignore-other-lib' })
  retainFailed(a, 'chat', owner, record)
  memory.set(
    'paperviz:unsaved:1:' + a + ':' + JSON.stringify(['note', origin, '1']),
    JSON.stringify({ origin, row: note }),
  )
  assert.deepEqual(counts, [1, 2])
  const items = allFailed(a)
  assert.equal(items.length, 2)
  assert.equal(items.filter((i) => i.volatile).length, 1)
  const out = recoveryContent(items)
  assert(!out.includes('ignore'))
  const { records } = JSON.parse(out)
  assert.equal(records[0].html, note.html)
  assert.equal(records[1].selection.image, image)
  assert.equal(records[1].draft, 'quota-failure')
  assert.equal(records[1].compare.paper, origin)
  assert.deepEqual(records[1].messages[0].evidence, { page: 4 })
  assert.equal(records[1].messages[1].partial, true)
  assert.equal(allFailed(a).length, 2, 'Export must not clear the only copy')
  forgetFailed(a, 'chat', record)
  forgetFailed(a, 'note', note)
  assert.deepEqual(counts, [1, 2, 1, 0])
  assert.equal(allFailed(b).length, 1)
})
