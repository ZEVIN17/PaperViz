'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { fixture, sample, modified } = require('./zotero-fixture.cjs')
const { candidate, inspect } = require('../../desktop/connect/zotero-file.cjs')

test('the local chooser ignores network locations, encoded separators and URL extras', () => {
  const name = path.resolve('synthetic #1.pdf')
  assert.equal(candidate(pathToFileURL(name).href), name)
  for (const value of [
    'https://example.invalid/unsafe.pdf',
    'file://host/share/network.pdf',
    'file:////host/share/path.pdf',
    'file:///folder%2Fhidden.pdf',
    'file:///document.pdf?x=1',
    'file:///folder/%0A.pdf',
    'file:///settings.json',
    'file:///document.pdf#page=4',
  ])
    assert.equal(candidate(value), undefined, value)
})
test('selecting an unrelated PDF stops a file comparison before opening that file', async (t) => {
  const { state, root, verify, check } = await fixture(t)
  state.pick = () => ({ filePaths: [path.join(root, 'does-not-exist.pdf')] })
  await assert.rejects(verify(await check()), /Choose the file identified by Zotero/)
})
test('replacing the selected file during the final metadata check invalidates even an earlier equal digest', async (t) => {
  const { state, id, store, verify, check } = await fixture(t)
  const plan = await check()
  let reads = 0
  state.intercept = async (resource) => {
    if (resource.endsWith(state.file.key) && ++reads === 2) {
      fs.renameSync(state.copied, state.copied + '.old')
      fs.writeFileSync(state.copied, modified)
    }
  }
  await assert.rejects(verify(plan, true), /Invalid or changed PDF/)
  assert.deepEqual(store.read(id), sample)
  assert.equal(store.list().papers.length, 1)
})
test('a symbolic link cannot stand in for a manually confirmed regular file', async (t) => {
  const { state } = await fixture(t)
  const name = state.copied + '.link.pdf'
  try {
    fs.symlinkSync(state.copied, name, 'file')
  } catch (error) {
    if (error.code === 'EPERM') return t.skip('No symbolic link privilege')
    throw error
  }
  await assert.rejects(inspect(name, new AbortController().signal, false), /Invalid or changed PDF/)
})
test('disconnect during a large comparison closes the file after the current block', async (t) => {
  const { state } = await fixture(t)
  fs.appendFileSync(state.copied, Buffer.alloc(1024 * 1024, 0x20))
  const controller = new AbortController()
  let reads = 0
  let opened
  const open = fsp.open
  t.mock.method(fsp, 'open', async (...args) => {
    const handle = await open(...args)
    opened = handle
    const read = handle.read.bind(handle)
    t.mock.method(handle, 'read', async (...params) => {
      const result = await read(...params)
      reads++
      controller.abort()
      return result
    })
    return handle
  })
  await assert.rejects(inspect(state.copied, controller.signal, false), { name: 'AbortError' })
  assert.equal(reads, 1)
  assert.equal(opened.fd, -1)
})
