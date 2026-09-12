import assert from 'node:assert/strict'
import test from 'node:test'
import type { NativeHighlight } from '../client/nativeAnnotationDataSource.ts'
import { anchoredScrollTop, annotationReconciliationError, arbitrateObservedPage, clampReaderPage, clampReaderZoom, copyWithFallback, LatestRequestGate, mutationFailureCount, overlapsPageSelection, ownsDocumentOperation, placeSelectionToolbar, shiftToolbarAnchorForScroll, visiblePageFromMetrics } from './contracts.ts'

const highlight: NativeHighlight = {
  id: 'highlight-1', paperId: 'paper-a', page: 4, text: 'owned annotation',
  rects: [{ left: .2, top: .3, width: .2, height: .04 }], color: '#ffeb3b',
  type: 'highlight', annotation: '', createdAt: '2026-09-12T00:00:00.000Z',
}

test('annotation overlap is limited to the selected paper and page', () => {
  const rects = [{ left: .39, top: .3, width: .1, height: .04 }]
  assert.equal(overlapsPageSelection(highlight, { paperId: 'paper-a', page: 4, rects }), true)
  assert.equal(overlapsPageSelection(highlight, { paperId: 'paper-b', page: 4, rects }), false)
  assert.equal(overlapsPageSelection(highlight, { paperId: 'paper-a', page: 5, rects }), false)
})

test('legacy two-percent tolerance applies only within a page', () => {
  assert.equal(overlapsPageSelection(highlight, { paperId: 'paper-a', page: 4, rects: [{ left: .415, top: .3, width: .01, height: .04 }] }), true)
  assert.equal(overlapsPageSelection(highlight, { paperId: 'paper-a', page: 4, rects: [{ left: .421, top: .3, width: .01, height: .04 }] }), false)
})

test('programmatic scrolling suppresses intermediate pages and releases at its target', () => {
  const guard = { page: 12, until: 2_000, phase: 'seeking' as const }
  assert.deepEqual(arbitrateObservedPage(2, guard, 1_100), { accept: false, guard, stabilizePage: null })
  const target = arbitrateObservedPage(12, guard, 1_200)
  assert.deepEqual(target, { accept: false, guard: { page: 12, until: 2_000, phase: 'settling' }, stabilizePage: 12 })
  assert.deepEqual(arbitrateObservedPage(13, target.guard, 1_300), { accept: false, guard: target.guard, stabilizePage: null })
  assert.deepEqual(arbitrateObservedPage(13, target.guard, 2_001), { accept: true, guard: null, stabilizePage: null })
})

test('restored positions clamp to document and legacy zoom bounds', () => {
  assert.equal(clampReaderPage(99, 25), 25)
  assert.equal(clampReaderPage(0, 25), 1)
  assert.equal(clampReaderZoom(.4), .5)
  assert.equal(clampReaderZoom(3.2), 3)
})

test('async document ownership rejects stale generation and cross-paper results', () => {
  assert.equal(ownsDocumentOperation({ generation: 3, paperId: 'a' }, { generation: 3, paperId: 'a' }), true)
  assert.equal(ownsDocumentOperation({ generation: 2, paperId: 'a' }, { generation: 3, paperId: 'a' }), false)
  assert.equal(ownsDocumentOperation({ generation: 3, paperId: 'b' }, { generation: 3, paperId: 'a' }), false)
})

test('toolbar placement is pane-relative, measured, clamped and flips below near the top', () => {
  assert.deepEqual(placeSelectionToolbar({ x: 105, top: 52, bottom: 68 }, { left: 100, top: 40, width: 500, height: 600 }, { width: 200, height: 42 }), { left: 108, top: 38, below: true, arrowLeft: 12 })
  assert.deepEqual(placeSelectionToolbar({ x: 700, top: 240, bottom: 260 }, { left: 100, top: 40, width: 500, height: 600 }, { width: 200, height: 42 }), { left: 392, top: 190, below: false, arrowLeft: 188 })
})

test('toolbar anchor follows PDF viewport scroll without discarding the selection', () => {
  assert.deepEqual(shiftToolbarAnchorForScroll({ x: 240, top: 300, bottom: 320 }, { x: 15, y: 80 }), { x: 225, top: 220, bottom: 240 })
})

test('progressive page measurement preserves the current page anchor', () => {
  assert.equal(anchoredScrollTop(900, 120, 168), 948)
})

test('DOM viewport metrics select the actually scrolled page for header updates', () => {
  assert.equal(visiblePageFromMetrics([
    { page: 2, top: -810, bottom: -18, height: 792 },
    { page: 3, top: -2, bottom: 790, height: 792 },
    { page: 4, top: 806, bottom: 1598, height: 792 },
  ], { top: 0, bottom: 700, height: 700 }), 3)
})

test('clipboard rejection falls back and reports actual fallback result', async () => {
  assert.equal(await copyWithFallback(async () => { throw new Error('denied') }, () => true), true)
  assert.equal(await copyWithFallback(async () => { throw new Error('denied') }, () => false), false)
})

test('partial annotation mutation failure is detected for truth reconciliation', () => {
  assert.equal(mutationFailureCount([{ status: 'fulfilled', value: undefined }, { status: 'rejected', reason: new Error('delete failed') }]), 1)
})

test('deferred GET race applies only the newest request token', async () => {
  const gate = new LatestRequestGate()
  const applied: string[] = []
  let resolveOld: ((value: string) => void) | undefined
  let resolveNew: ((value: string) => void) | undefined
  const oldResult = new Promise<string>(resolve => { resolveOld = resolve })
  const newResult = new Promise<string>(resolve => { resolveNew = resolve })
  const oldToken = gate.begin()
  const oldTask = oldResult.then(value => { if (gate.owns(oldToken)) applied.push(value) })
  const newToken = gate.begin()
  const newTask = newResult.then(value => { if (gate.owns(newToken)) applied.push(value) })
  resolveNew?.('new'); await newTask
  resolveOld?.('old'); await oldTask
  assert.deepEqual(applied, ['new'])
})

test('reload failure messages distinguish mutation failure from uncertain success', () => {
  assert.equal(annotationReconciliationError(null, 'GET failed'), '标注操作已完成，但无法确认最新状态：GET failed')
  assert.equal(annotationReconciliationError('DELETE failed', null), '标注操作失败：DELETE failed；已重新同步实际状态。')
})
