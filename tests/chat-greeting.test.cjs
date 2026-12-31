const test = require('node:test')
const assert = require('node:assert/strict')
const { chatGreeting } = require('../src/chat-greeting.js')

test('empty conversations greet readers in both languages at the local time boundary', () => {
  const periods = [
    [5, '早上好', 'Good morning'],
    [11, '中午好', 'Hi there'],
    [14, '下午好', 'Good afternoon'],
    [18, '晚上好', 'Good evening'],
    [22, '夜深了', 'It’s late'],
  ]
  for (const [hour, zh, en] of periods) {
    const boundary = new Date(2026, 11, 31, hour)
    const before = chatGreeting(new Date(+boundary - 1))
    const after = chatGreeting(boundary)
    assert.equal(before.delay, 1)
    assert.notDeepEqual(before.zh, after.zh)
    assert.notDeepEqual(before.en, after.en)
    assert(after.zh[0].startsWith(zh))
    assert(after.en[0].startsWith(en))
    assert(after.delay > 0)
    assert.equal(boundary.getHours(), hour)
  }
})

test('the same night greeting continues across midnight until 5 a.m.', () => {
  const beforeMidnight = new Date(2026, 11, 31, 23, 59, 59)
  const afterMidnight = new Date(2027, 0, 1, 0, 0, 0)
  const a = chatGreeting(beforeMidnight)
  const b = chatGreeting(afterMidnight)
  assert.deepEqual(a.zh, b.zh)
  assert.deepEqual(a.en, b.en)
  for (const time of [beforeMidnight, afterMidnight]) {
    assert.equal(+time + chatGreeting(time).delay, +new Date(2027, 0, 1, 5))
  }
})
