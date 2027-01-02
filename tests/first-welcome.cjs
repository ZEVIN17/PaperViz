'use strict'
// Follow the same path as a first-time reader. Never hide or disable a dialog.
module.exports = async function startReading(page) {
  const letter = page.locator('dialog[open] .pv-first-letter')
  await letter.locator('[data-initial-focus]').click()
  await letter.waitFor({ state: 'hidden' })
}
