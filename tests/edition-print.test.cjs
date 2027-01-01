const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { PDFDocument } = require('pdf-lib')
const { dual } = require('../src/export.js')
const { setImmediate: tick } = require('node:timers/promises')

async function open(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return getDocument({
    data: Uint8Array.from(data),
    verbosity: 0,
    standardFontDataUrl: path.resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
  }).promise
}
async function make(labels, print, { active = () => true, width = () => 420, progress, report } = {}) {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const source = await PDFDocument.create()
  const rows = labels.map((label, i) => {
    const text = 'Readers took seven seconds to find the table.'
    const page = source.addPage([width(i), 320])
    page.drawText(text, { x: 30, y: 260, size: 12 })
    return {
      num: i + 1,
      blocks: [{ text, x: 30 / width(i), y: 48 / 320, bottom: 60 / 320 }],
      translations: [label],
    }
  })
  const bytes = await source.save()
  const pdf = await open(bytes)
  try {
    return await dual(bytes, rows, print, report, {
      pdf,
      ops: OPS,
      measure: (s) => s.length * 0.5,
      active,
      progress,
    })
  } finally {
    await pdf.loadingTask.destroy()
  }
}
async function printed(html, extra = 0) {
  const doc = await PDFDocument.create()
  const [, w, h] = /@page\{size:([.\d]+)pt ([.\d]+)pt/.exec(html)
  for (const [, text] of html.matchAll(/<span [^>]*>([^<]+)<\/span>/g))
    doc.addPage([+w + extra, +h]).drawText(text, { x: 30, y: 260, size: 12 })
  return doc.save()
}
const labels = Array.from({ length: 61 }, (_, i) => 'Label ' + (i + 1))
test('two in-flight batches retain source order, exact adjacent reuse, and changed sheet sizes', async () => {
  const names = labels.slice()
  names[2] = names[1]
  names[18] = names[4]
  names[19] = names[18]
  names[36] = names[18]
  names[54] = names[36]
  let stats,
    running = 0,
    peak = 0
  const jobs = [],
    progress = []
  const second = Promise.withResolvers()
  const bytes = await make(
    names,
    async (html) => {
      const k = jobs.push(html.match(/<section>/g).length)
      peak = Math.max(peak, ++running)
      if (k === 1) await second.promise
      const data = await printed(html)
      if (k === 2) second.resolve()
      running--
      return data
    },
    {
      width: (i) => (i >= 54 ? 430 : 420),
      progress: (n, total) => progress.push([n, total]),
      report: (mode, value) => {
        assert.equal(mode, 'aligned')
        stats = value
      },
    },
  )
  assert.equal(peak, 2)
  assert.deepEqual(jobs, [17, 16, 17, 7])
  assert.equal(stats.printed, 57)
  assert.equal(stats.reused, 4)
  assert.deepEqual(
    progress,
    names.map((_, i) => [i + 1, names.length]),
  )
  const doc = await open(bytes)
  try {
    assert.equal(doc.numPages, names.length)
    for (const [i, name] of names.entries()) {
      const page = await doc.getPage(i + 1)
      assert.equal(page.view[2], i >= 54 ? 861 : 841)
      assert((await page.getTextContent()).items.some((x) => x.str === name))
    }
  } finally {
    await doc.loadingTask.destroy()
  }
})
test('a rejected print releases its sibling and never starts the next pair', async () => {
  let count = 0,
    closed = false
  const second = Promise.withResolvers()
  await assert.rejects(
    make(labels, async (html) => {
      const n = ++count
      if (n === 1) {
        await second.promise
        throw Error('print error')
      }
      second.resolve()
      await tick()
      closed = true
      return printed(html)
    }),
    /print error/,
  )
  assert.equal(count, 2)
  assert(closed)
})
test('cancellation while preparing the next pages waits for the first view and publishes nothing', async () => {
  let active = true,
    closed = false,
    count = 0,
    prepared = 0,
    reported = false
  const done = Promise.withResolvers()
  // The print checkpoint itself can yield under load. Wait for both
  // signals so this exercises cancellation of a real in-flight view.
  function cancelDuringPrint() {
    if (count && prepared >= 21) {
      active = false
      done.resolve()
    }
  }
  await assert.rejects(
    make(
      labels,
      async (html) => {
        count++
        cancelDuringPrint()
        await done.promise
        await tick()
        closed = true
        return printed(html)
      },
      {
        active: () => active,
        progress: (n) => {
          prepared = n
          cancelDuringPrint()
        },
        report: () => (reported = true),
      },
    ),
    { name: 'AbortError' },
  )
  assert.equal(count, 1)
  assert(prepared >= 21)
  assert(closed && !reported)
})
test('cancellation before the first full batch starts no print and publishes nothing', async () => {
  let active = true
  await assert.rejects(
    make(labels, () => assert.fail('unexpected print'), {
      active: () => active,
      progress: (n) => {
        if (n === 18) active = false
      },
      report: () => assert.fail('unexpected result'),
    }),
    { name: 'AbortError' },
  )
})
test('a wrong sheet size is rejected even when all text in the following batch would be reused', async () => {
  let count = 0
  await assert.rejects(
    make(Array(36).fill('Same label'), (html) => {
      count++
      return printed(html, 4)
    }),
    /Printed geometry/,
  )
  assert.equal(count, 1)
})

test('the third batch starts while the second is pending and can reuse its unresolved plate', async () => {
  const names = labels.slice()
  names[36] = names[18]
  const third = Promise.withResolvers()
  const jobs = []
  let running = 0,
    peak = 0
  const bytes = await make(names, async (html) => {
    const job = jobs.push(html.match(/<section>/g).length)
    peak = Math.max(peak, ++running)
    try {
      if (job === 2) await third.promise
      return await printed(html)
    } finally {
      running--
      if (job === 3) third.resolve()
    }
  })
  assert.deepEqual(jobs, [18, 18, 17, 7])
  assert.equal(peak, 2)
  const doc = await open(bytes)
  try {
    const page = await doc.getPage(37)
    assert((await page.getTextContent()).items.some((x) => x.str === names[18]))
  } finally {
    await doc.loadingTask.destroy()
  }
})

test('cancel while two views print and a third batch is being laid out', async () => {
  const done = Promise.withResolvers()
  let count = 0,
    closed = 0,
    prepared = 0,
    active = true
  function stop() {
    if (count === 2 && prepared >= 45) {
      active = false
      done.resolve()
    }
  }
  await assert.rejects(
    make(
      labels,
      async (html) => {
        count++
        stop()
        await done.promise
        await tick()
        closed++
        return printed(html)
      },
      {
        active: () => active,
        progress: (n) => {
          prepared = n
          stop()
        },
        report: () => assert.fail('unexpected result'),
      },
    ),
    { name: 'AbortError' },
  )
  assert(prepared >= 45)
  assert.equal(count, 2)
  assert.equal(closed, 2)
})

test('a late second failure drains the third view and never starts the fourth', async () => {
  const third = Promise.withResolvers()
  let count = 0,
    closed = 0
  await assert.rejects(
    make(
      labels,
      async (html) => {
        const job = ++count
        try {
          if (job === 2) {
            await third.promise
            throw Error('late print error')
          }
          if (job === 3) {
            third.resolve()
            await tick()
          }
          return await printed(html)
        } finally {
          closed++
        }
      },
      { report: () => assert.fail('unexpected result') },
    ),
    /late print error/,
  )
  assert.equal(count, 3)
  assert.equal(closed, 3)
})
