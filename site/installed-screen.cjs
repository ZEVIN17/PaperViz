'use strict'
const { createHash } = require('node:crypto')

// A second copy of a development screenshot could match the build input
// perfectly. Require the independent receipt from the installed reader.
function verifyScreen(receipt, version, filename, image) {
  const sha = createHash('sha256').update(image).digest('hex')
  if (
    receipt?.passed !== true ||
    receipt.packaged !== true ||
    receipt.version !== version ||
    !/^[a-f0-9]{64}$/.test(receipt.asar) ||
    receipt.screens?.[filename] !== sha
  )
    throw Error('No matching installed-app screenshot for ' + filename)
}
const showcase = ['welcome', 'space', 'agent', 'desk', 'translate', 'note', 'chat', 'vision']
module.exports = { verifyScreen, showcase }
