'use strict'

// Electron creates the hidden window before ready-to-show. A rendered button
// can pass Playwright's visibility check before macOS accepts pointer input.
module.exports = async function waitForDesktopWindow(app, page) {
  await page.locator('.app').waitFor()
  if (process.platform !== 'darwin') return
  await app.evaluate(async ({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const waitFor = (event) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Desktop window did not ' + event)), 6800)
        win.once(event, () => {
          clearTimeout(timer)
          resolve()
        })
      })
    if (!win.isVisible()) await waitFor('show')
    if (!win.isFocused()) {
      const focused = waitFor('focus')
      if (process.env.GITHUB_ACTIONS === 'true') app.focus({ steal: true })
      win.focus()
      await focused
    }
  })
  await page.waitForFunction(
    () => !document.hidden && document.hasFocus() && document.fonts.status === 'loaded',
  )
}
