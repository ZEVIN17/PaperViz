import assert from 'node:assert/strict'
import test from 'node:test'
import type { PaperContext } from '../assistant/domain.ts'
import { PaperVizTranslationController } from '../translation/controller.ts'
import type { TranslationRuntime, TranslationState } from '../translation/domain.ts'

test('a deferred translation cannot persist or publish after its paper request is invalidated', async () => {
  let resolveTranslation: ((value: string) => void) | undefined
  const deferred = new Promise<string>(resolve => { resolveTranslation = resolve })
  let markStarted: (() => void) | undefined
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const runtime: TranslationRuntime = { translate: async () => { markStarted?.(); return deferred }, cancel: async () => undefined }
  const saved: string[] = []
  const controller = new PaperVizTranslationController(runtime, {
    get: async () => null,
    save: async result => { saved.push(result.paperId) },
  })
  const context: PaperContext = {
    paperId: 'paper-a', title: 'A', currentPage: 2, totalPages: 4,
    currentPageText: 'source', selectedText: null, readerPosition: { page: 2, zoom: 1 },
  }
  const updates: TranslationState[] = []
  let current = true
  const task = controller.translate({ mode: 'page', context, sourceText: 'source', targetLanguage: 'zh-CN' }, state => updates.push(state), () => current)
  await started
  current = false
  resolveTranslation?.('译文')
  await task
  assert.deepEqual(saved, [])
  assert.equal(updates.some(update => update.status === 'success'), false)
})
