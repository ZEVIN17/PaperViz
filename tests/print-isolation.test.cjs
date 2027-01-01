'use strict'
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { createPrinter } = require('../desktop/printer.cjs')

function setup(startup, print, load) {
  const created = []
  const contents = []
  const partition = {
    setPermissionCheckHandler(fn) {
      assert.equal(fn(), false)
    },
    setPermissionRequestHandler(fn) {
      fn(null, 'camera', (allow) => assert.equal(allow, false))
    },
    webRequest: {
      onBeforeRequest(fn) {
        for (const url of ['about:blank', 'data:text/html,a', 'https://example.invalid', 'file:///secret'])
          fn({ url }, ({ cancel }) => assert.equal(cancel, /^(?:file|https):/.test(url)))
      },
    },
  }
  class WebContentsView {
    constructor({ webPreferences }) {
      assert.deepEqual(webPreferences, {
        session: partition,
        sandbox: true,
        javascript: false,
        nodeIntegration: false,
        contextIsolation: true,
        spellcheck: false,
      })
      const trace = { urls: [], closed: 0 }
      created.push(trace)
      this.webContents = Object.assign(new EventEmitter(), {
        isDestroyed: () => !!trace.closed,
        isCrashed: () => !!trace.crashed,
        getURL: () => trace.urls.at(-1),
        setWindowOpenHandler: (handler) => assert.equal(handler().action, 'deny'),
        loadURL: async (url) => {
          assert.equal(trace.closed, 0)
          trace.urls.push(url)
          if (url === 'about:blank') return startup?.()
          assert.match(url, /^data:text\/html;charset=utf-8,/)
          const html = decodeURIComponent(url.slice(url.indexOf(',') + 1))
          assert(html.includes("default-src 'none';style-src 'unsafe-inline';img-src data:"))
          assert(html.includes('<title>PaperViz</title>'))
          let blocked = false
          this.webContents.emit('will-frame-navigate', {
            preventDefault: () => {
              blocked = true
            },
          })
          assert(blocked)
          return load?.()
        },
        printToPDF: async (options) => {
          assert.deepEqual(options, {
            printBackground: true,
            preferCSSPageSize: true,
            generateTaggedPDF: true,
          })
          return print ? print() : trace.urls.at(-1)
        },
        close() {
          trace.closed++
          this.emit('destroyed')
        },
      })
      contents.push(this.webContents)
    }
    setBounds({ width, height }) {
      assert.equal(width, 800)
      assert.equal(height, 600)
    }
  }
  const session = {
    fromPartition(name, options) {
      assert(!name.startsWith('persist:'))
      assert.equal(options.cache, false)
      return partition
    },
  }
  return { created, contents, ...createPrinter({ WebContentsView, session }) }
}

test('only one blank sheet can wait, and dismissal or expiry releases it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { created, prepare, discard } = setup()
  prepare('unknown')
  assert.equal(created.length, 0)
  prepare('note')
  prepare('edition')
  discard('edition')
  assert.deepEqual(created, [{ urls: ['about:blank'], closed: 0 }])
  discard('note')
  prepare('edition')
  t.mock.timers.tick(3000)
  prepare('note')
  discard()
  assert.deepEqual(
    created.map((x) => x.closed),
    [1, 1, 1],
  )
})

test('simultaneous documents never share a view, even while a blank load is pending', async () => {
  const startup = Promise.withResolvers()
  const { created, prepare, print } = setup(() => startup.promise)
  prepare('edition')
  const first = print('alpha')
  const second = print('beta')
  assert.equal(created.length, 2)
  startup.resolve()
  const [one, two] = await Promise.all([first, second])
  assert(one.endsWith('alpha') && !one.includes('beta'))
  assert(two.endsWith('beta') && !two.includes('alpha'))
  assert.deepEqual(
    created.map((x) => [x.urls.length, x.closed]),
    [
      [2, 1],
      [1, 1],
    ],
  )
})

test('a failed load or crashed blank falls back without reusing a document', async () => {
  const startup = Promise.withResolvers()
  const { created, prepare, print } = setup(() => startup.promise)
  prepare('edition')
  const job = print('test')
  startup.reject(Error('failed'))
  assert((await job).endsWith('test'))
  assert.deepEqual(
    created.map((x) => x.closed),
    [1, 1],
  )
  const other = setup()
  other.prepare('note')
  other.created[0].crashed = true
  await other.print('fresh')
  assert.deepEqual(
    other.created.map((x) => x.closed),
    [1, 1],
  )
})

test('encoding and native printing errors dispose the sheet without retrying any private markup', async () => {
  const { created, prepare, print } = setup(undefined, () => {
    throw Error('failed: data:text/html,private')
  })
  prepare('note')
  await assert.rejects(print('\ud800'), URIError)
  await assert.rejects(print('test'), (e) => /failed/.test(e.message) && !e.message.includes('private'))
  assert.deepEqual(
    created.map((x) => x.closed),
    [1, 1],
  )
})

// Only promises from these in-memory stand-ins should need to settle.
// A missing shutdown signal must fail the test, not leave it waiting.
function settled(job) {
  return Promise.race([
    job,
    new Promise((_, reject) => setImmediate(reject, Error('Print still waiting for renderer'))),
  ])
}

test('shutdown closes claimed, fresh and idle views before private markup loads', async () => {
  const startup = Promise.withResolvers()
  const p = setup(() => startup.promise)
  p.prepare('note')
  const first = p.print('one')
  const second = p.print('two')
  p.prepare('edition')
  p.shutdown()
  p.shutdown()
  await Promise.all([assert.rejects(settled(first), /failed/), assert.rejects(settled(second), /failed/)])
  startup.resolve()
  p.prepare('note')
  await assert.rejects(p.print('late'), /failed/)
  assert.deepEqual(p.created, [
    { urls: ['about:blank'], closed: 1 },
    { urls: [], closed: 1 },
    { urls: ['about:blank'], closed: 1 },
  ])
})

test('a claimed blank that crashes or expires starts a fresh view without waiting for native load', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const crashed of [true, false]) {
    const startup = Promise.withResolvers()
    const p = setup(() => startup.promise)
    p.prepare('note')
    const result = p.print('fresh')
    if (crashed) p.contents[0].emit('render-process-gone')
    else t.mock.timers.tick(3000)
    assert((await settled(result)).endsWith('fresh'))
    startup.reject(Error('late'))
    assert.deepEqual(p.created[0], { urls: ['about:blank'], closed: 1 })
    assert.equal(p.created[1].closed, 1)
  }
})

test('a crashed print leaves another job and subsequent exports usable', async () => {
  const started = Promise.withResolvers()
  const stalled = Promise.withResolvers()
  let prints = 0
  const p = setup(undefined, () => {
    if (++prints !== 1) return 'printed'
    started.resolve()
    return stalled.promise
  })
  const first = p.print('one')
  await settled(started.promise)
  const second = p.print('two')
  p.contents[0].emit('render-process-gone')
  await assert.rejects(settled(first), /failed/)
  assert.equal(await settled(second), 'printed')
  assert.equal(await settled(p.print('three')), 'printed')
  stalled.reject(Error('late'))
  assert.deepEqual(
    p.created.map((x) => x.closed),
    [1, 1, 1],
  )
})

for (const stage of ['loading', 'printing']) {
  test('shutdown or renderer loss while ' + stage + ' rejects even a stalled native call', async () => {
    for (const event of ['shutdown', 'destroyed', 'render-process-gone']) {
      const started = Promise.withResolvers()
      const native = Promise.withResolvers()
      let prints = 0
      const stall = () => {
        started.resolve()
        return native.promise
      }
      const p = setup(
        undefined,
        () => {
          prints++
          return stall()
        },
        stage === 'loading' ? stall : undefined,
      )
      const result = p.print('private')
      await settled(started.promise)
      p.discard('note')
      assert.equal(p.created[0].closed, 0)
      if (event === 'shutdown') p.shutdown()
      else {
        if (event === 'destroyed') p.created[0].closed++
        p.contents[0].emit(event)
      }
      await assert.rejects(
        settled(result),
        (e) => /failed/.test(e.message) && !e.message.includes('private'),
      )
      native.resolve('late')
      p.shutdown()
      assert.equal(prints, stage === 'loading' ? 0 : 1)
      assert.equal(p.created.length, 1)
      assert.equal(p.created[0].closed, 1)
    }
  })
}
