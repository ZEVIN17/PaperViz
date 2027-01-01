const { test } = require('node:test')
const assert = require('node:assert/strict')
const { compactPassages, joinedQuote } = require('../src/translation-envelope.js')
const { translateBlocks } = require('../src/translator.js')

const model = 'qwen2.5:7b'
const rows = ['“A higher score may', 'indicate a lower error.”', 'Check the scale.', 'Study notes']
const translated = ['“较高得分可能', '表示较小的误差。”', '检查刻度。', '研究笔记']
const joined = ['@A “较高得分可能表示较小的误差。”', '@B', '@C 旧译一', '@D 旧译二']
const text = (parts) =>
  parts.length === 1 ? parts[0] : parts.map((s, i) => '⟦PV' + (i + 1) + '⟧ ' + s).join('\n')
const compact = (parts) => compactPassages(text(parts), model, 'zh')
const straight = (s) => s.replace(/[“”]/gu, '"')
const copies = (parts, n = 1) =>
  Array.from({ length: n }, (_, i) =>
    parts.map((s, j) => ({ text: s, page: i + 1, key: 'zh-' + (i + 1) + '-' + j })),
  ).flat()

test('only a closed translation followed by a separate empty B signals a joined quote', () => {
  assert.equal(typeof joinedQuote, 'symbol')
  for (const count of [3, 4]) {
    for (const parts of [rows, rows.map(straight)]) {
      for (const reply of [joined, joined.map(straight)]) {
        const map = compact(parts.slice(0, count))
        assert.equal(map.restore(reply.slice(0, count).join('\n')), joinedQuote)
        assert.equal(
          map.restore(reply.slice(0, count).with(1, '@B 独立译文').join('\n')),
          text(
            reply
              .slice(0, count)
              .with(1, '@B 独立译文')
              .map((s) => s.slice(3)),
          ),
        )
      }
    }
  }
})

test('ordinary paragraphs, nested quotes and unrelated routes retain their existing recovery path', () => {
  const answer = joined.join('\n')
  for (const source of [
    rows.with(0, 'A higher score may'),
    rows.with(1, 'indicate a lower error.'),
    rows.with(0, 'Note “A higher score may'),
    rows.with(1, 'indicate a lower error.” Further text.'),
    rows.with(1, 'Indicate a lower error.”'),
    rows.with(1, 'indicate “low” error.”'),
    rows.with(0, '“A “higher” score may'),
    rows.with(1, 'indicate a lower error."'),
    rows.slice(0, 2),
    [...rows, 'One more paragraph.'],
  ]) {
    const reply = source.length === 5 ? answer + '\n@E 甲' : joined.slice(0, source.length).join('\n')
    assert.equal(compact(source).restore(reply), '')
  }
  assert.equal(compactPassages(text(rows), 'another-model', 'zh'), undefined)
  assert.equal(compactPassages(text(rows), model, 'en'), undefined)
  assert.equal(compactPassages(text(rows), model, 'zh').restore(answer.replace('\n@B', '@B')), '')
})

test('missing, duplicated, partial and stray markers never turn into a trusted repair hint', () => {
  for (const reply of [
    joined.with(0, '@A “未闭合'),
    joined.with(0, '@A 无引号'),
    joined.with(0, '@A “甲” “乙”'),
    joined.with(0, '@A “甲@B乙”'),
    joined.with(0, '@A “甲”后记'),
    joined.with(0, '@A “”'),
    joined.with(1, '@C'),
    joined.with(1, '@B @B'),
    joined.with(2, '@C'),
    joined.with(3, '@C 重复'),
    joined.with(2, '@C 重复 @D'),
    joined.slice(0, 3),
    [...joined, '@E 多余'],
    [...joined, '尾注'],
  ])
    assert.equal(compact(rows).restore(reply.join('\n')), '')
})

test('the failed half is skipped and all original keys survive reuse of the committed repairs', async () => {
  for (const count of [3, 4])
    for (const concurrency of [1, 2, 4, 8]) {
      const parts = rows.slice(0, count)
      const input = copies(parts, 12)
      const saved = {},
        calls = []
      await translateBlocks(input, {
        active: () => true,
        probe: true,
        concurrency,
        priority: () => 4,
        query: async (payload, n) => {
          calls.push(payload)
          if (n) return compact(parts).restore(joined.slice(0, count).join('\n'))
          if (payload === parts[0]) return translated[0]
          if (payload === parts[1]) return translated[1]
          assert.equal(payload, text(parts.slice(2)))
          return text(translated.slice(2, count))
        },
        write: async (delta) => {
          for (const [key, value] of Object.entries(delta)) {
            assert(!Object.hasOwn(saved, key))
            saved[key] = value
          }
        },
      })
      assert.deepEqual(calls, [text(parts), parts[0], parts[1], text(parts.slice(2))])
      assert.deepEqual(saved, Object.fromEntries(input.map((b, i) => [b.key, translated[i % count]])))
    }
})

test('cancelling a quote repair preserves completed keys and drops later results', async () => {
  const saved = {},
    calls = []
  let live = true
  await translateBlocks(copies(rows, 8), {
    active: () => live,
    query: async (payload, n) => {
      calls.push(payload)
      if (n) return compact(rows).restore(joined.join('\n'))
      if (payload === rows[0]) return translated[0]
      live = false
      return translated[1]
    },
    write: async (delta) => Object.assign(saved, delta),
  })
  assert.deepEqual(calls, [text(rows), rows[0], rows[1]])
  assert.deepEqual(saved, { 'zh-1-0': translated[0] })
})

test('a string from another route cannot impersonate a local recovery hint', async () => {
  const calls = []
  await translateBlocks(copies(rows), {
    active: () => true,
    query: async (payload, n) => {
      calls.push(payload)
      return n ? 'Symbol(joined quote)' : payload
    },
    write: async () => {},
  })
  assert.deepEqual(calls, [text(rows), text(rows.slice(0, 2)), text(rows.slice(2))])
})
