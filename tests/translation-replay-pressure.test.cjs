const test = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const { translateBlocks } = require('../src/translator.js')

function blocks(pages) {
  return pages.flatMap((rows, i) =>
    rows.map((text, j) => ({ page: i + 1, key: 'zh-' + (i + 1) + '-' + j, text })),
  )
}

function record() {
  const saved = new Map()
  return {
    saved,
    async write(rows) {
      for (const [key, value] of Object.entries(rows)) {
        assert(!saved.has(key), 'Duplicate write for ' + key)
        saved.set(key, value)
      }
    },
  }
}

// Exactly 256 original batches, but the first splits into enough individual
// replies to leave just one free slot when the two tail requests race.
async function checkLastSlot(tail, repeated) {
  const pages = Array.from({ length: 256 - tail.length }, (_, i) => ['Unique observation ' + i])
  for (let i = 1; i < tail.length; i++) pages[0].push('Detail ' + i)
  for (const letter of tail) pages.push(['Tail ' + letter])
  const items = blocks(pages)
  const { saved, write } = record()
  let calls = 0
  const target = 'Tail ' + repeated
  await translateBlocks(items, {
    active: () => true,
    concurrency: 2,
    query: async (text) => {
      if (text.startsWith('⟦')) return 'missing markers'
      if (text === 'Tail A') await tick()
      return text === target ? '译文 ' + ++calls : text
    },
    write,
  })
  assert.equal(calls, 1)
  assert.equal(saved.size, items.length)
  for (const { key, text } of items) assert.equal(saved.get(key), text === target ? '译文 1' : text)
}

test('a repaired first page cannot displace the final repeated request from the replay budget', async () => {
  await checkLastSlot('AABA', 'A')
})

test('a slow one-off reply must not take the last slot from a recurring batch', async () => {
  await checkLastSlot('ABBCB', 'B')
})

test('a long deck with missing markers leaves space for validated repairs', async () => {
  const pages = Array.from({ length: 512 }, (_, i) => [
    'Topic ' + String(i % 256).padStart(3, '0'),
    'Study details',
  ])
  const items = blocks(pages)
  for (const broken of [32, 256]) {
    const { saved, write } = record()
    let calls = 0,
      shared = 0
    await translateBlocks(items, {
      active: () => true,
      concurrency: 4,
      query: async (text) => {
        calls++
        if (text === 'Study details') shared++
        const heading = /^⟦PV1⟧ Topic (\d+)/u.exec(text)
        if (heading) {
          await tick()
          if (Number(heading[1]) < broken) return 'no markers'
        }
        return text
      },
      write,
    })
    assert.equal(shared, 1)
    assert(calls <= (broken === 32 ? 322 : 770), 'Extra calls after rejected batches: ' + calls)
    assert.equal(saved.size, items.length)
    for (const item of items) assert.equal(saved.get(item.key), item.text)
  }
})

test('a late first batch stays reusable after more than 256 successful split replies', async () => {
  const title = ['Repeated heading ' + 'study '.repeat(24), 'Caption']
  const other = [title[0].replace('Repeated', 'Distinct'), 'Caption']
  const pages = [title, title, other, title]
  for (let n = 0; n < 19; n++) {
    pages.push(Array.from({ length: 14 }, (_, i) => 'Item ' + (14 * n + i)))
  }
  const items = blocks(pages)
  const { saved, write } = record()
  const gate = Promise.withResolvers()
  let calls = 0
  const task = translateBlocks(items, {
    active: () => true,
    concurrency: 4,
    priority: () => 1,
    query: async (text) => {
      if (text.includes('Repeated heading')) {
        const version = ++calls
        await gate.promise
        return text.replace('Repeated', '译文 ' + version)
      }
      if (text.startsWith('⟦') && text.includes('Item ')) return 'missing markers'
      return text
    },
    write,
  })
  await tick()
  const repaired = [...saved.values()].filter((v) => v.startsWith('Item ')).length
  gate.resolve()
  await task
  assert.equal(repaired, 19 * 14)
  assert.equal(calls, 1)
  assert.equal(saved.size, items.length)
  for (const { key, text } of items) assert.equal(saved.get(key), text.replace('Repeated', '译文 1').trim())
})

test('one-off body pages leave room for identical appendix batches even if every page starts alike', async () => {
  const body = Array.from({ length: 260 }, (_, i) => [
    'Figure caption',
    'Unique body observation number ' + i + '.',
  ])
  const appendix = Array.from({ length: 640 }, (_, i) => ['Figure caption', 'Panel ' + (i % 8)])
  const items = blocks([...body, ...appendix])
  for (const concurrency of [1, 2, 4, 8]) {
    const { saved, write } = record()
    const calls = new Map()
    let peak = 0,
      active = 0
    await translateBlocks(items, {
      active: () => true,
      concurrency,
      probe: true,
      priority: () => 1,
      query: async (text) => {
        peak = Math.max(peak, ++active)
        await tick()
        active--
        calls.set(text, (calls.get(text) ?? 0) + 1)
        return text.replace('Figure caption', '图注').replace('Panel', '图板')
      },
      write,
    })
    assert.equal(calls.size, 268)
    assert.equal(
      [...calls.values()].reduce((s, n) => s + n, 0),
      268,
    )
    assert(peak <= concurrency)
    assert.equal(saved.size, items.length)
    for (const { key, text } of items)
      assert.equal(saved.get(key), text.replace('Figure caption', '图注').replace('Panel', '图板'))
  }
})

test('a unique full batch cannot discard a common single-passage repair', async () => {
  const pages = Array.from({ length: 280 }, (_, i) => ['Intro ' + i, 'Shared term'])
  const items = blocks(pages)
  const { saved, write } = record()
  let shared = 0
  await translateBlocks(items, {
    active: () => true,
    concurrency: 4,
    query: async (text) => {
      if (text.startsWith('⟦')) return 'missing delimiters'
      if (text === 'Shared term') return '同一术语 ' + ++shared
      return text
    },
    write,
  })
  assert.equal(shared, 1)
  for (const { key, text } of items)
    assert.equal(saved.get(key), text === 'Shared term' ? '同一术语 1' : text)
})

test('common rows in different sequences never authorize reusing a different batch', async () => {
  const pages = Array.from({ length: 257 }, (_, i) => ['Prose ' + i])
  for (const p of [
    ['A group', 'B group'],
    ['B group', 'A group'],
    ['A group', 'B group'],
  ])
    pages.push(p)
  const { saved, write } = record()
  let pairs = 0
  await translateBlocks(blocks(pages), {
    active: () => true,
    concurrency: 1,
    query: async (text) => {
      if (!text.startsWith('⟦')) return text
      pairs++
      return text.replaceAll('group', '组 ' + pairs)
    },
    write,
  })
  assert.equal(pairs, 2)
  assert.equal(saved.get('zh-258-0'), 'A 组 1')
  assert.equal(saved.get('zh-259-1'), 'A 组 2')
  assert.equal(saved.get('zh-260-0'), 'A 组 1')
})
