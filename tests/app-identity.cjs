// Hash the archive used by this process, not a release directory next to it.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
module.exports = async function record(app, record) {
  const file = await app.evaluate(({ app }) => app.isPackaged && app.getAppPath())
  assert(file && file.endsWith('.asar'))
  const asar = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  if (record.asar) assert.equal(asar, record.asar)
  record.asar = asar
}
