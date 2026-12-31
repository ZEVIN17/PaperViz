// One renderer owns all reading sessions. Share slots across papers so a
// background translation cannot multiply the adapter's request budget.
const pools = new Map()
const cooldowns = new Map()
const widths = new Map([
  ['single', 1],
  ['two', 2],
  ['four', 4],
  ['eight', 8],
])

function poolFor(provider) {
  if (pools.has(provider)) return pools.get(provider)
  let running = 0
  const queue = new Set()
  function drain() {
    for (const next of queue) {
      if (running >= next.limit()) break
      queue.delete(next)
      running++
      next.run().finally(() => {
        running--
        drain()
      })
    }
  }
  function schedule(limit, signal, work) {
    if (signal.aborted) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const entry = {
        limit,
        async run() {
          signal.removeEventListener('abort', cancel)
          try {
            resolve(signal.aborted ? undefined : await work())
          } catch (error) {
            reject(error)
          }
        },
      }
      function cancel() {
        queue.delete(entry)
        resolve()
        drain()
      }
      queue.add(entry)
      signal.addEventListener('abort', cancel, { once: true })
      drain()
    })
  }
  pools.set(provider, schedule)
  return schedule
}

function delay(ms, signal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
  })
}

export function translationQueue(provider, service, parallel, signal) {
  const automatic = !widths.has(parallel)
  let limit = Math.min(service.maximum ?? 1, widths.get(parallel) ?? service.concurrency ?? 1)
  const schedule = poolFor(provider)
  // Credentials/endpoint changes rotate the binding. A different model
  // at the same destination still shares that connection's rate limit.
  const binding = service.expected?.binding
  async function afterCooldown(send) {
    while (!signal.aborted) {
      const cooldown = cooldowns.get(provider)
      const wait = cooldown?.binding === binding && cooldown?.until - Date.now()
      if (!(wait > 0)) return send()
      await delay(wait, signal)
    }
  }
  let recovery
  // Once throttled, serialize retries and any smaller fallback requests
  // from batches already running. Do not compete for another pool slot.
  function recover(send) {
    recovery = recovery ? recovery.then(() => afterCooldown(send)) : afterCooldown(send)
    return recovery
  }
  return {
    concurrency: limit,
    // Establish a usable response before fanning out to external CLIs
    // and compatible servers with unknown rate limits or memory capacity.
    probe: automatic && limit > 1 && provider !== 'codex',
    schedule: (work) => schedule(() => limit, signal, work),
    async query(send) {
      if (signal.aborted) return
      if (recovery) return recover(send)
      try {
        return await afterCooldown(send)
      } catch (error) {
        // Retry only an explicit pre-generation HTTP rejection. Never
        // replay an ambiguous disconnect, timeout or billable response.
        const match = String(error.message).match(
          /^(?:Error invoking remote method 'call': Error: )?HTTP 429 · retry-after=(\d+) ·/,
        )
        if (!['api', 'local'].includes(provider) || !match || +match[1] > 15 || signal.aborted) throw error
        const prior = cooldowns.get(provider)
        const until = Date.now() + Math.max(1, +match[1]) * 1000
        if (prior?.binding !== binding || !(prior?.until >= until))
          cooldowns.set(provider, { binding, until })
        limit = 1
        return recover(send)
      }
    },
  }
}
