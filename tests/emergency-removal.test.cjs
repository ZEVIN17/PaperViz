'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const {
  pendingRemoval,
  recoveryScope,
  retainFailed,
  forgetFailed,
  failedEntries,
} = require('../src/entries.js')
function setup(t) {
  const values = new Map()
  const store = {
    get length() {
      return values.size
    },
    key: (i) => [...values.keys()][i],
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (value.includes('volatile')) throw Error('quota')
      values.set(key, value)
    },
    removeItem(key) {
      if (store.block) throw Error('locked')
      values.delete(key)
    },
  }
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true })
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else delete globalThis.localStorage
  })
  return store
}
test('The same number of unsaved copies can conceal a late edit, replacement or a volatile fallback', async (t) => {
  setup(t)
  const dir = '/fake/new',
    scope = await recoveryScope(dir)
  const owner = '1'.repeat(64)
  const write = (id, html) => retainFailed(scope, 'note', owner, { owner, id, html })
  const read = () =>
    failedEntries(scope, 'note', owner)
      .map((i) => i.row.html)
      .sort()
  const plan = () => pendingRemoval(dir, [owner])
  const none = await plan()
  write('1', 'v1')
  assert.equal(none.matches(), false)
  write('2', 'original')
  const first = await plan()
  assert(first.matches())
  assert.equal(first.count, 2)
  write('1', 'v2')
  assert(!first.matches())
  const second = await plan()
  forgetFailed(scope, 'note', { owner, id: '1' })
  write('3', 'fresh')
  assert.equal((await plan()).count, second.count)
  assert(!second.matches())
  const third = await plan()
  write('3', 'volatile v3')
  assert(!third.matches())
  assert(!third.clear())
  assert.deepEqual(read(), ['volatile v3'])
  const fourth = await plan()
  assert(fourth.clear())
  assert.deepEqual(read(), [])
})
test('A cleanup failure must not destroy the last copy in memory', async (t) => {
  const store = setup(t)
  const dir = '/fake/blocked',
    scope = await recoveryScope(dir),
    owner = '2'.repeat(64)
  retainFailed(scope, 'note', owner, { owner, id: 'local', html: 'volatile' })
  const plan = await pendingRemoval(dir, [owner])
  store.block = true
  assert(!plan.clear())
  assert.equal(failedEntries(scope, 'note', owner)[0].row.html, 'volatile')
  store.block = false
  assert(plan.clear())
})
