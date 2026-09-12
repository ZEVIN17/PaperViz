import assert from 'node:assert/strict'
import test from 'node:test'
import { PaperVizReaderController } from './controller.ts'
import type { ReaderDataSource, ReaderPosition } from './domain.ts'

test('load restores persisted page and clamps persisted zoom to the legacy range', async () => {
  const dataSource: ReaderDataSource = {
    getPaper: async () => ({ id: 'paper-a', title: 'Paper', pdfUrl: '/paper.pdf' }),
    getPosition: async () => ({ paperId: 'paper-a', page: 12, zoom: 4 }),
  }
  const controller = new PaperVizReaderController(dataSource, 'paper-a')
  await controller.load()
  assert.deepEqual(controller.state, {
    kind: 'ready', paper: { id: 'paper-a', title: 'Paper', pdfUrl: '/paper.pdf' },
    position: { paperId: 'paper-a', page: 12, zoom: 3 },
  })
})

test('position writes serialize so an older slow save cannot finish after the latest page', async () => {
  const writes: ReaderPosition[] = []
  let releaseFirst: (() => void) | undefined
  const firstWrite = new Promise<void>(resolve => { releaseFirst = resolve })
  const dataSource: ReaderDataSource = {
    getPaper: async () => ({ id: 'paper-a', title: 'Paper', pdfUrl: '/paper.pdf' }),
    savePosition: async position => { writes.push(position); if (writes.length === 1) await firstWrite },
  }
  const controller = new PaperVizReaderController(dataSource, 'paper-a')
  await controller.load()
  const savingPage2 = controller.savePosition({ paperId: 'paper-a', page: 2, zoom: 1 })
  const savingPage12 = controller.savePosition({ paperId: 'paper-a', page: 12, zoom: 1 })
  assert.deepEqual(writes.map(write => write.page), [2])
  releaseFirst?.()
  await Promise.all([savingPage2, savingPage12])
  assert.deepEqual(writes.map(write => write.page), [2, 12])
})
