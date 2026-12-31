'use strict'
const { verifyScreen } = require('../../site/installed-screen.cjs')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fixture = Buffer.from('isolated installed application')
const name = 'zh-translate.png'
const { version } = require('../../package.json')
const ticket = {
  passed: true,
  packaged: true,
  version,
  asar: 'f'.repeat(64),
  screens: { [name]: createHash('sha256').update(fixture).digest('hex') },
}
verifyScreen(ticket, version, name, fixture)
const note = { ...ticket, screens: { 'zh-note.png': ticket.screens[name] } }
verifyScreen(note, version, 'zh-note.png', fixture)
const cases = [
  [ticket, version, name, Buffer.from('development image')],
  [note, version, 'zh-note.png', Buffer.from('unverified note')],
  [note, version, name, fixture],
  [ticket, version, 'en-translate.png', fixture],
  [ticket, version, 'zh-note.png', fixture],
  [ticket, '1.1.1', name, fixture],
  ...[{ passed: false }, { packaged: false }, { asar: undefined }, { screens: {} }].map((edit) => [
    { ...ticket, ...edit },
    version,
    name,
    fixture,
  ]),
]
for (const args of cases) assert.throws(() => verifyScreen(...args), /No matching installed-app/)
console.log(JSON.stringify({ passed: true, simulated: true, accepted: 2, rejected: cases.length }))
