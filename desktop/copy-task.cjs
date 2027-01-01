'use strict'
// Only a native directory picker can choose a parent. The renderer gets
// progress, cancellation and a final receipt; it never supplies a path.
const { Worker, parentPort, workerData } = require('node:worker_threads')
const copy = require('./library-copy.cjs')
const stopped = 'Copy cancelled / 已取消复制'
const busy = 'A copy is already in progress / 正在复制书库'

function manager(store, notify) {
  let active
  let last = { state: 'idle' }
  const state = (data) => {
    last = data
    notify({ type: 'library-copy', ...data })
  }
  return {
    status: () => last,
    idle: () => active?.settled,
    cancel: () => {
      if (active) {
        Atomics.store(active.stop, 0, 1)
        state({ ...last, state: 'stopping' })
      }
    },
    async start(folder) {
      if (active) throw Error(busy)
      const { root } = store
      const options = { ...copy.destination(root, folder), expected: copy.boundSource(store) }
      const stop = new Int32Array(new SharedArrayBuffer(4))
      const job = new Worker(__filename, { workerData: { root, options, stop } })
      let finish
      active = {
        stop,
        settled: new Promise((resolve) => {
          finish = resolve
        }),
      }
      state({ state: 'running' })
      try {
        const receipt = await new Promise((resolve, reject) => {
          job.on('message', (msg) => {
            if (msg.receipt) resolve(msg.receipt)
            else if (msg.error) reject(Error(msg.error))
            else if (!Atomics.load(stop, 0)) state({ state: 'running', ...msg.progress })
          })
          job.once('error', reject)
          job.once('exit', () => reject(Error('Copy interrupted / 复制中断')))
        })
        state({ state: 'complete', ...receipt })
        return last
      } catch (e) {
        if (e.message === stopped) {
          state({ state: 'cancelled' })
          return last
        }
        state({ state: 'failed', message: e.message })
        throw e
      } finally {
        active = null
        finish()
      }
    },
  }
}
async function run() {
  const { root, options, stop } = workerData
  let reported = 0
  try {
    const receipt = await copy.snapshotAsync(root, options, {
      check() {
        if (Atomics.load(stop, 0)) throw Error(stopped)
      },
      progress(data) {
        const now = Date.now()
        if (!data.done || data.done === data.total || now - reported >= 120) {
          parentPort.postMessage({ progress: data })
          reported = now
        }
      },
    })
    parentPort.postMessage({ receipt })
  } catch (e) {
    parentPort.postMessage({ error: e.message })
  }
}
if (parentPort && workerData?.options && workerData?.stop) run()
module.exports = { manager }
