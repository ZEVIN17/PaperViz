'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')

// Run the real handlers with a controllable frame queue. Electron supplies
// the actual button lifecycle in bench/nextperf/ink-cancel.mjs.
const hooks = registerHooks({
  resolve(name, context, next) {
    const stub =
      name === 'react'
        ? 'export const useRef = current => ({current}), useEffect = fn => { window.dispose = fn() }'
        : name === './ui'
          ? 'export const call = (...args) => window.call(...args)'
          : null
    if (stub) return { url: 'data:text/javascript,' + encodeURIComponent(stub), shortCircuit: true }
    return next(name, context)
  },
})
const { usePrintIntent } = require('../src/print-intent.js')
hooks.deregister()

function fixture(t) {
  const calls = []
  const frames = new Map()
  let frame = 0
  global.window = Object.assign(new EventTarget(), {
    async call(...args) {
      calls.push(args)
    },
  })
  global.requestAnimationFrame = (fn) => {
    frames.set(++frame, fn)
    return frame
  }
  global.cancelAnimationFrame = (id) => frames.delete(id)
  t.after(() => {
    window.dispose?.()
    delete global.window
    delete global.requestAnimationFrame
    delete global.cancelAnimationFrame
    assert.equal(frames.size, 0)
  })
  return {
    calls,
    tick() {
      for (const [key, fn] of [...frames]) {
        frames.delete(key)
        fn()
      }
    },
  }
}
const left = { isPrimary: true, button: 0, target: { textContent: 'private' } }

test('inactive controls, Ctrl, secondary pointers, repeats and immediate clicks send no warmup', (t) => {
  const f = fixture(t)
  assert.deepEqual(usePrintIntent('note', false), {})
  const b = usePrintIntent('note', true)
  for (const overrides of [{ ctrlKey: true }, { button: 1 }, { button: 2 }, { isPrimary: false }])
    b.onPointerDown({ ...left, ...overrides })
  b.onKeyDown({ key: 'Enter' })
  b.onKeyDown({ key: ' ', repeat: true })
  f.tick()
  b.onPointerDown(left)
  b.onClickCapture()
  f.tick()
  assert.deepEqual(f.calls, [])
})

test('each cancel path drops a queued frame or discards a started view exactly once', (t) => {
  const f = fixture(t)
  const cancel = [
    (b) => b.onBlur(),
    (b) => b.onPointerCancel(),
    (b) => b.onPointerLeave(),
    (b) => b.onKeyDown({ key: 'Escape' }),
    () => window.dispatchEvent(new Event('blur')),
    () => window.dispose(),
  ]
  for (const kind of ['note', 'edition']) {
    for (const close of cancel) {
      for (const started of [false, true]) {
        const b = usePrintIntent(kind, true)
        b.onPointerDown(left)
        b.onPointerDown(left)
        b.onKeyDown({ key: ' ' })
        if (started) f.tick()
        close(b)
        window.dispose()
        f.tick()
        assert.deepEqual(
          f.calls.splice(0),
          started
            ? [
                ['print.prepare', { kind }],
                ['print.discard', { kind }],
              ]
            : [],
        )
      }
    }
  }
})

test('Space transfers only a blank preparation to click, with no document access or late discard', (t) => {
  const f = fixture(t)
  const b = usePrintIntent('note', true)
  b.onKeyDown({ key: ' ', target: left.target })
  f.tick()
  b.onKeyDown({ key: ' ', repeat: true })
  b.onPointerDown(left)
  f.tick()
  b.onClickCapture()
  b.onBlur()
  window.dispose()
  assert.deepEqual(usePrintIntent('note', false), {})
  window.dispatchEvent(new Event('blur'))
  f.tick()
  assert.deepEqual(f.calls, [['print.prepare', { kind: 'note' }]])
})
