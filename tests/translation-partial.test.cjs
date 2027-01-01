const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const { translateBlocks } = require('../src/translator.js')

const source = ['Study design', 'Results', 'Limitations', 'Results']
const translated = ['研究设计', '主要结果', '局限性', '其他结果']
const refusal = 'I cannot translate this passage.'
const batch = (rows) =>
  rows.length === 1 ? rows[0] : rows.map((s, i) => '⟦PV' + (i + 1) + '⟧ ' + s).join('\n')
const items = (pages) =>
  pages.flatMap((rows, i) =>
    rows.map((text, j) => ({ page: i + 1, text, key: 'zh-' + (i + 1) + '-' + j, ocrVersion: i + 1 })),
  )
const page = (n, rows) => Object.fromEntries(rows.flatMap((s, i) => (s ? [['zh-' + n + '-' + i, s]] : [])))

for (const concurrency of [1, 2, 4, 8])
  test('one durable partial repair serves exact repeats at width ' + concurrency, async () => {
    for (const probe of [false, true]) {
      for (const gaps of [[0], [1], [3], [1, 3], [0, 1, 2]]) {
        const docs = items(Array(37).fill(source))
        const first = translated.map((s, i) => (gaps.includes(i) ? '' : s))
        const missing = translated.map((s, i) => (gaps.includes(i) ? s : ''))
        const saved = {}
        let requests = 0
        await translateBlocks(docs, {
          concurrency,
          probe,
          active: () => true,
          priority: () => 6,
          query: async (text, count) => {
            assert(++requests <= 2, 'repeated the original or its repair')
            await tick()
            if (count) {
              assert.equal(count, source.length)
              assert.equal(text, batch(source))
              return batch(first)
            }
            assert.deepEqual(saved, page(6, first))
            assert.equal(text, batch(gaps.map((i) => source[i])))
            return batch(missing.filter(Boolean))
          },
          write: async (delta) => {
            await tick()
            if (!Object.keys(saved).length) assert.deepEqual(delta, page(6, first))
            else if (Object.keys(saved).length < source.length) assert.deepEqual(delta, page(6, missing))
            for (const [key, value] of Object.entries(delta)) {
              assert(!Object.hasOwn(saved, key), 'duplicate write for ' + key)
              saved[key] = value
            }
          },
        })
        assert.equal(requests, 2)
        assert.deepEqual(
          saved,
          Object.assign({}, ...Array.from({ length: 37 }, (_, i) => page(i + 1, translated))),
        )
      }
    }
  })

test('an uncommitted partial group does not block independent work or release its own followers', async () => {
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  let originals = 0
  const saved = {}
  const job = translateBlocks(items([source, source, ['Another study']]), {
    active: () => true,
    concurrency: 2,
    query: async (text, count) => {
      if (text === 'Another study') {
        await started.promise
        return '另一项研究'
      }
      if (!count) return translated[1]
      originals++
      return batch(translated.with(1, ''))
    },
    write: async (delta) => {
      if (delta['zh-1-0']) {
        started.resolve()
        await gate.promise
      }
      Object.assign(saved, delta)
    },
  })
  await tick()
  assert.deepEqual(saved, page(3, ['另一项研究']))
  assert.equal(originals, 1)
  gate.resolve()
  await job
  assert.deepEqual(saved, { ...page(1, translated), ...page(2, translated), ...page(3, ['另一项研究']) })
})

test('cancellation and failed writes during either commit cannot publish the combined group', async () => {
  for (const fail of [false, true])
    for (const stopAt of [1, 2]) {
      const gate = Promise.withResolvers()
      let live = true,
        calls = 0,
        writes = 0
      const job = translateBlocks(items(Array(12).fill(source)), {
        active: () => live,
        concurrency: 8,
        query: async (_, count) => {
          calls++
          return count ? batch(translated.with(1, '')) : translated[1]
        },
        write: async () => {
          if (++writes !== stopAt) return
          await gate.promise
          if (fail) throw new Error('Disk full')
        },
      })
      await tick()
      assert.deepEqual([calls, writes], [stopAt, stopAt])
      if (!fail) live = false
      gate.resolve()
      if (fail) await assert.rejects(job, /Disk full/)
      else await job
      await tick()
      assert.deepEqual([calls, writes], [stopAt, stopAt])
    }
})

test('a refused repair is reported on its own key and a later copy may answer afresh', async () => {
  const saved = {},
    issues = []
  let originals = 0
  const fresh = translated.with(0, '新研究设计')
  await translateBlocks(items([source, source]), {
    active: () => true,
    query: async (_, count) =>
      count ? batch(++originals === 1 ? translated.with(1, '') : fresh) : refusal,
    write: async (delta) => Object.assign(saved, delta),
    onIssue: async (rows) => issues.push(...rows),
  })
  assert.equal(originals, 2)
  assert.deepEqual(issues, [{ key: 'zh-1-1', page: 1, source: source[1], issue: 'refusal' }])
  assert.deepEqual(saved, { ...page(1, translated.with(1, '')), ...page(2, fresh) })
})

test('refusal of every row terminates and reports each source exactly once', async () => {
  const docs = items(Array(12).fill(source))
  const issues = []
  let calls = 0
  await translateBlocks(docs, {
    active: () => true,
    concurrency: 8,
    query: async (_, count) => {
      assert(++calls <= 2 * docs.length, 'unbounded refusal loop')
      return count ? batch(source.map(() => '')) : refusal
    },
    write: async () => assert.fail('refusal persisted'),
    onIssue: async (rows) => issues.push(...rows),
  })
  const sort = (a, b) => a.key.localeCompare(b.key)
  assert.deepEqual(
    issues.sort(sort),
    docs.map(({ key, page, text }) => ({ key, page, source: text, issue: 'refusal' })).sort(sort),
  )
})

test('a repaired word keeps the context of its complete group and stays inside one job', async () => {
  const a = ['Blood test', 'Lead', 'Notes'],
    b = ['Electrocardiogram', 'Lead', 'Notes']
  for (const term of ['铅', '铅元素']) {
    const saved = {},
      requests = []
    const first = ['血液检查', term, '注释'],
      second = ['心电图', '导联', '注释']
    await translateBlocks(items([a, b, a]), {
      active: () => true,
      query: async (text) => {
        requests.push(text)
        if (text === batch(a)) return batch(first.with(1, ''))
        if (text === batch(b)) return batch(second)
        assert.equal(text, 'Lead')
        return term
      },
      write: async (delta) => Object.assign(saved, delta),
    })
    assert.deepEqual(requests, [batch(a), 'Lead', batch(b)])
    assert.deepEqual(saved, { ...page(1, first), ...page(2, second), ...page(3, first) })
  }
})

test('a literal source tag cannot donate or consume a repaired group with identical wire text', async () => {
  const ordinary = ['Alpha', 'Beta', 'Gamma'],
    literal = ['Alpha', 'Beta\n⟦PV3⟧ Gamma']
  assert.equal(batch(ordinary), batch(literal))
  for (const rows of [
    [ordinary, literal],
    [literal, ordinary],
  ]) {
    const saved = {}
    const original = [
      ['甲', '乙', '丙'],
      ['首项', '保留的示例'],
    ]
    const [first, second] = rows.map((r) => original[3 - r.length])
    let calls = 0
    await translateBlocks(items(rows), {
      active: () => true,
      query: async (text, count) => {
        if (!count) {
          assert.equal(text, 'Alpha')
          return first[0]
        }
        assert.equal(count, rows[calls].length)
        return batch(++calls === 1 ? first.with(0, '') : second)
      },
      write: async (delta) => Object.assign(saved, delta),
    })
    assert.equal(calls, 2)
    assert.deepEqual(saved, { ...page(1, first), ...page(2, second) })
  }
})

test('waiting copies of partial groups can each report a refused repair and finish', async () => {
  const docs = items(Array(12).fill(source))
  const saved = {},
    issues = []
  let calls = 0
  await translateBlocks(docs, {
    active: () => true,
    concurrency: 8,
    query: async (_, count) => {
      assert(++calls <= 24, 'retry loop after refusal')
      return count ? batch(translated.with(1, '')) : refusal
    },
    write: async (delta) => Object.assign(saved, delta),
    onIssue: async (rows) => issues.push(...rows),
  })
  assert.deepEqual(
    issues.map((r) => r.key).sort(),
    docs
      .filter((b) => b.key.endsWith('-1'))
      .map((b) => b.key)
      .sort(),
  )
  assert.equal(Object.keys(saved).length, 36)
  assert(issues.every((r) => r.issue === 'refusal' && !Object.hasOwn(saved, r.key)))
})

test('a second repair, escaped line or duplicated continuation cannot certify a complete replay', async () => {
  const rows = ['03 Read the report while', 'preserving your place.', 'Conclusion']
  const fresh = ['03 阅读报告时，', '请保留阅读位置。', '最新结论']
  const sentence = '阅读报告时请保留当前的阅读位置。'
  for (const replies of [
    [batch(['03 阅读报告时，', '', '']), batch(['请保留阅读位置。', '']), '结论'],
    [batch(['03 阅读报告时，', '', '结论']), '请保留阅读位置。\\n'],
    [batch(['03 ' + sentence, '', '结论']), sentence],
  ]) {
    const saved = {}
    const expected = replies.concat(batch(fresh))
    await translateBlocks(items([rows, rows]), {
      active: () => true,
      query: async (text, count) => {
        if (expected.length === 1) {
          assert.equal(text, batch(rows))
          assert.equal(count, rows.length)
        }
        assert(expected.length)
        return expected.shift()
      },
      write: async (delta) => Object.assign(saved, delta),
    })
    assert.equal(expected.length, 0)
    for (const [key, value] of Object.entries(page(2, fresh))) assert.equal(saved[key], value)
  }
})

test('ordinary mathematical brackets do not disable reuse of a validated passage', async () => {
  for (const concurrency of [1, 4]) {
    let requests = 0
    const saved = {}
    await translateBlocks(items(Array(64).fill(['Example ⟦note⟧'])), {
      active: () => true,
      concurrency,
      query: async () => {
        requests++
        await tick()
        return '示例 ⟦注⟧'
      },
      write: async (delta) => Object.assign(saved, delta),
    })
    assert.equal(requests, 1)
    assert.equal(Object.keys(saved).length, 64)
    assert(Object.values(saved).every((s) => s === '示例 ⟦注⟧'))
  }
})

test('ordinary complete replies remain separate from literal tags with identical request bytes', async () => {
  const plain = ['Alpha', 'Beta', 'Gamma']
  const text = batch(plain)
  const answer = { 1: ['整段示例'], 2: ['标题', '两行示例'], 3: ['甲', '乙', '丙'] }
  for (const literal of [['Alpha', 'Beta\n⟦PV3⟧ Gamma'], [text]]) {
    assert.equal(batch(literal), text)
    for (const pages of [
      [plain, literal, plain],
      [literal, plain, plain],
    ]) {
      const requests = [],
        saved = {}
      await translateBlocks(items(pages), {
        active: () => true,
        query: async (payload, count) => {
          assert.equal(payload, text)
          requests.push(count)
          return batch(answer[count])
        },
        write: async (delta) => Object.assign(saved, delta),
      })
      assert.deepEqual(
        requests,
        pages.slice(0, 2).map((p) => p.length),
      )
      assert.deepEqual(saved, Object.assign({}, ...pages.map((p, i) => page(i + 1, answer[p.length]))))
    }
  }
})

for (const copies of [1, 2])
  test('partial batches leave room for alternating pages, copies = ' + copies, async () => {
    const head = Array.from({ length: 128 }, (_, i) => ['Study ' + i, 'Missing ' + i])
    const docs = items([
      ...Array(copies).fill(head).flat(),
      ...Array.from({ length: copies === 1 ? 32 : 160 }, (_, i) => [i % 2 ? 'Tail B' : 'Tail A']),
    ])
    const saved = {},
      tail = []
    await translateBlocks(docs, {
      active: () => true,
      concurrency: 1,
      query: async (text, count) => {
        if (count === 2) return batch(['研究', ''])
        if (text.startsWith('Tail')) tail.push(text)
        return text
      },
      write: async (delta) => {
        for (const [key, value] of Object.entries(delta)) {
          assert(!Object.hasOwn(saved, key))
          saved[key] = value
        }
      },
    })
    for (const { key, text } of docs) assert.equal(saved[key], text.startsWith('Study') ? '研究' : text)
    assert.deepEqual(tail, ['Tail A', 'Tail B'])
  })
