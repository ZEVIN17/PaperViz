const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const { translateBlocks } = require('../src/translator.js')
const { compactPassages } = require('../src/translation-envelope.js')

function slides(labels) {
  return labels.flatMap((label, i) =>
    ['Study ' + label, 'Results'].map((text, j) => ({
      page: i + 1,
      text,
      key: 'zh-' + (i + 1) + '-' + j,
    })),
  )
}

test('reuse an identical split only after both validated halves are durable', async () => {
  for (const concurrency of [1, 2, 4, 8]) {
    const items = slides(Array(24).fill('A'))
    const values = new Map()
    const captured = []
    let ready = false
    await translateBlocks(items, {
      active: () => true,
      concurrency,
      probe: true,
      query: async (text) => {
        captured.push(text)
        if (ready) assert.fail('sent again after successful repair')
        await tick()
        if (text.startsWith('⟦')) return 'malformed'
        return text.replace('Study', '研究').replace('Results', '结果')
      },
      write: async (entries) => {
        await tick()
        for (const [k, v] of Object.entries(entries)) {
          assert(!values.has(k))
          values.set(k, v)
        }
        if (values.has('zh-1-0') && values.has('zh-1-1')) ready = true
      },
    })
    assert.equal(captured.length, 3)
    for (const item of items)
      assert.equal(values.get(item.key), item.text === 'Results' ? '结果' : '研究 A')
  }
})

test('a refused repair never becomes the translation of a later page', async () => {
  const saved = {}
  const refused = []
  let failed = false,
    attempts = 0
  await translateBlocks(slides(['A', 'A', 'B']), {
    active: () => true,
    query: async (text) => {
      if (text.startsWith('⟦')) {
        attempts++
        if (attempts === 1) return 'bad'
        return text.replace('Study A', '试验 A').replace('Study B', '研究 B').replace('Results', '结果')
      }
      if (text === 'Results' && !failed) {
        failed = true
        return ''
      }
      return '研究 A'
    },
    onIssue: async (problems) => refused.push(...problems),
    write: async (rows) => Object.assign(saved, rows),
  })
  assert.equal(attempts, 3)
  assert.equal(saved['zh-1-0'], '研究 A')
  assert.equal(saved['zh-1-1'], undefined)
  assert.deepEqual(
    refused.map((p) => p.key),
    ['zh-1-1'],
  )
  assert.equal(saved['zh-2-0'], '试验 A')
  assert.equal(saved['zh-3-0'], '研究 B')
})

test('a literal line break can delimit compact labels but never consumes source escapes', () => {
  const compact = (a) => compactPassages('⟦PV1⟧ ' + a + '\n⟦PV2⟧ Heading', 'qwen2.5:7b', 'zh')
  assert.equal(compact('First').restore('@A 初次\\n@B 标题'), '⟦PV1⟧ 初次\n⟦PV2⟧ 标题')
  assert.equal(compact('First').restore('@A 初次\\r\\n@B 标题'), '⟦PV1⟧ 初次\n⟦PV2⟧ 标题')
  assert.equal(compact('Print \\n').restore('@A 输出 \\n\n@B 标题'), '⟦PV1⟧ 输出 \\n\n⟦PV2⟧ 标题')
  assert.equal(compact('Print \\n').restore('@A 输出 \\n@B 标题'), '')
  for (const r of [
    '@A 甲\\n@A 乙',
    '@A 甲\\n@C 乙',
    '@A 甲\\n@B 乙\\n@B 丙',
    '@A 甲\\n@B 乙\\n@B',
    '@A 甲\\n@B\\n@B 乙',
    '@A 甲\\n@B 乙\\\\n@B',
    '@A 甲\\n@B 乙@B',
    '@A  \\n@B 乙',
    '@A 甲\\\\n@B 乙',
    '@A 甲\\n@B',
    '@A 甲\\n@B 乙\n尾注',
  ]) {
    assert.equal(compact('First').restore(r), '')
  }
})

test('a literal source marker must not match a previously repaired partition', async () => {
  const pages = [
    ['Alpha', 'Beta', 'Gamma'],
    ['Alpha'],
    ['Beta\n⟦PV3⟧ Gamma'],
    ['Alpha', 'Beta\n⟦PV3⟧ Gamma'],
  ]
  const items = pages.flatMap((rows, i) => rows.map((text, j) => ({ text, page: i + 1, key: i + '-' + j })))
  const out = {}
  await translateBlocks(items, {
    active: () => true,
    query: async (text, n) => ['', '单独段落', '⟦PV1⟧ 第一段\n⟦PV2⟧ 第二段', 'bad'][n] || text,
    write: async (delta) => Object.assign(out, delta),
  })
  assert.equal(out['3-0'], '第一段')
  assert.equal(out['3-1'], '第二段')
})

test('a second half that has not committed cannot authorize further reuse', async () => {
  for (const mode of ['cancel', 'reject']) {
    const reached = Promise.withResolvers()
    const resume = Promise.withResolvers()
    let active = true,
      writes = 0,
      calls = 0
    const job = translateBlocks(slides(Array(28).fill('A')), {
      active: () => active,
      concurrency: 8,
      probe: true,
      query: async (text) => {
        calls++
        return text.startsWith('⟦') ? 'missing' : text
      },
      write: async () => {
        if (++writes !== 2) return
        reached.resolve()
        await resume.promise
        if (mode === 'reject') throw Error('Disk full')
      },
    })
    await reached.promise
    await tick()
    assert.equal(calls, 3)
    if (mode === 'cancel') active = false
    resume.resolve()
    if (mode === 'reject') await assert.rejects(job, /Disk full/)
    else await job
    assert.equal(calls, 3)
    assert.equal(writes, 2)
  }
})

test('an intact envelope cannot assign the same translated sentence to a list item and its continuation', async () => {
  const rows = [
    ['03 Check the graph while', '03 检查图表时，'],
    ['keeping your place. Data are on page 9.', '请保留阅读位置。数据在第 9 页。'],
  ]
  for (const separator of ['\n', '\\n'])
    for (const repeatedNumber of [false, true])
      for (const order of [rows, [...rows].reverse()]) {
        const items = order.map(([text], i) => ({ text, key: 'p' + i, page: 1 }))
        const requests = []
        const saved = {}
        await translateBlocks(items, {
          active: () => true,
          query: async (text) => {
            requests.push(text)
            if (text.startsWith('⟦'))
              return order
                .map(
                  ([s], i) =>
                    '⟦PV' +
                    (i + 1) +
                    '⟧ ' +
                    (repeatedNumber || s.startsWith('03 ') ? '03 ' : '') +
                    '检查图表时请保留阅读位置。数据在第 9 页。',
                )
                .join(separator)
            return rows.find(([s]) => s === text)[1]
          },
          write: async (data) => {
            Object.assign(saved, data)
          },
        })
        assert.deepEqual(saved, { p0: order[0][1], p1: order[1][1] })
        assert.equal(requests.length, 3)
      }
})

test('a literal escape in source code belongs to that passage, including next to a numbered item', async () => {
  const body = '保留源代码中的换行转义符及其缩进'
  const items = [
    { page: 1, key: 'a', text: '03 Print the literal \\n' },
    { page: 1, key: 'b', text: 'and compare with the next example.' },
  ]
  const saved = {}
  let calls = 0
  await translateBlocks(items, {
    active: () => true,
    query: async () => {
      calls++
      return '⟦PV1⟧ 03 ' + body + '\\n\n⟦PV2⟧ ' + body
    },
    write: async (data) => Object.assign(saved, data),
  })
  assert.equal(calls, 1)
  assert.deepEqual(saved, { a: '03 ' + body + '\\n', b: body })
})

test('keep genuine repeated list items, headings and different numbered results in a single request', async () => {
  for (const rows of [
    [
      ['03 Keep your place while reading the document.', '03 阅读这份文件时请保留当前的阅读位置。'],
      ['keep your place while reading the document.', '阅读这份文件时请保留当前的阅读位置。'],
    ],
    [
      ['05 View', '05 视图'],
      ['view', '视图'],
    ],
    [
      ['01 Monday', '01 第一组样本的测量时间均小于一秒。'],
      ['02 Tuesday', '02 第一组样本的测量时间均小于一秒。'],
    ],
    [
      ['03 Test the label', '03 请核对并记录当前表格中的结果。'],
      ['and save it.', '并将记录的结果保存在当前的便笺中。'],
    ],
  ]) {
    let calls = 0
    const values = {}
    await translateBlocks(
      rows.map(([text], i) => ({ text, page: 1, key: 'k' + i })),
      {
        active: () => true,
        query: async () => {
          calls++
          return rows.map(([, t], i) => '⟦PV' + (i + 1) + '⟧ ' + t).join('\n')
        },
        write: async (data) => Object.assign(values, data),
      },
    )
    assert.equal(calls, 1)
    assert.deepEqual(
      Object.values(values),
      rows.map(([, t]) => t),
    )
  }
})

test('separate a repeated continuation without splitting a later label from its measurement', async () => {
  const texts = [
    '03 Check the graph while',
    'keeping your place. Data are on page 9.',
    'Lead',
    '5 mg',
    'Study duration',
    'View report',
  ]
  const expected = [
    '03 检查图表时，',
    '请保留阅读位置。数据在第 9 页。',
    '铅',
    '5 mg',
    '研究时长',
    '查看报告',
  ]
  const items = Array.from({ length: 8 }, (_, page) =>
    texts.map((text, i) => ({ text, key: page + '-' + i, page: page + 1 })),
  ).flat()
  const saved = {}
  let calls = 0
  await translateBlocks(items, {
    active: () => true,
    query: async (text) => {
      calls++
      return text
        .split('\n')
        .map((line) => {
          const label = line.match(/^⟦PV\d+⟧ /u)?.[0] || ''
          const i = texts.indexOf(line.slice(label.length))
          assert(i >= 0)
          if (i <= 1 && text.includes(texts[0]) && text.includes(texts[1]))
            return label + (i === 0 ? '03 ' : '') + '检查图表时请保留阅读位置。数据在第 9 页。'
          if (i === 2 && !text.includes(texts[3])) return label + '导联'
          return label + expected[i]
        })
        .join('\n')
    },
    write: async (data) => Object.assign(saved, data),
  })
  assert.deepEqual(
    items.map((b) => saved[b.key]),
    Array(8).fill(expected).flat(),
  )
  assert.equal(calls, 3)
})

test('a repeated numbered continuation can also shift earlier lines before the first obvious duplicate', async () => {
  const rows = [
    ['01 Choose a colour from', '01 请从这里选择颜色'],
    ['the toolbar for this mark.', '使用工具栏添加标记。'],
    ['02 Quote the result.', '02 引用这条结果。'],
    ['Lead', '铅'],
    ['5 mg', '5 mg'],
    ['03 See the graph while', '03 查看图表时'],
    ['keeping your place on page 9.', '请保留在第 9 页的位置。'],
  ]
  const saved = {}
  const calls = []
  const items = Array.from({ length: 5 }, (_, p) =>
    rows.map(([text], i) => ({ text, key: p + '-' + i, page: p + 1 })),
  ).flat()
  await translateBlocks(items, {
    active: () => true,
    query: async (text) => {
      calls.push(text)
      return text
        .split('\n')
        .map((line) => {
          const tag = line.match(/^⟦PV\d+⟧ /u)?.[0] || ''
          const i = rows.findIndex(([raw]) => raw === line.slice(tag.length))
          assert(i >= 0)
          if (i < 3 && text.includes(rows[0][0]) && text.includes(rows[1][0]))
            return (
              tag + ['01 请从工具栏中选择颜色添加标记。', '引用这条结果。', '02 引用结果并保留原文。'][i]
            )
          if (i >= 5 && text.includes(rows[5][0]) && text.includes(rows[6][0]))
            return tag + (i === 5 ? '03 ' : '') + '查看图表时请保留在第 9 页的位置。'
          if (i === 3 && !text.includes(rows[4][0])) return tag + '导联'
          return tag + rows[i][1]
        })
        .join('\n')
    },
    write: async (values) => Object.assign(saved, values),
  })
  assert.deepEqual(
    items.map((x) => saved[x.key]),
    Array(5)
      .fill(rows.map((r) => r[1]))
      .flat(),
  )
  assert.equal(calls.length, 4)
})
