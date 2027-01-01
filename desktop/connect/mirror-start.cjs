'use strict'
// Start loading the writer while the explicit folder grant is being
// verified. This worker receives no paths or library data until commit.
const { parentPort, workerData } = require('node:worker_threads')
require('node:sqlite')
require('./reading-note.cjs')
require('./mirror-files.cjs')
require('./mirror-recovery.cjs')

parentPort.once('message', (settings) => {
  if (!settings?.grant || Atomics.load(new Int32Array(settings.cancelled), 0)) {
    parentPort.close()
    return
  }
  Object.assign(workerData, settings)
  require('./mirror-worker.cjs')
})
