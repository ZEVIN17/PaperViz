import type { NativeHighlight, NormalizedHighlightRect } from '../client/nativeAnnotationDataSource.ts'

export const READER_MIN_ZOOM = 0.5
export const READER_MAX_ZOOM = 3
export const READER_ZOOM_STEP = 0.2
export const ANNOTATION_OVERLAP_TOLERANCE = 0.02

export interface PageSelectionIdentity {
  paperId: string
  page: number
  rects: NormalizedHighlightRect[]
}

export function rectsOverlap(left: NormalizedHighlightRect, right: NormalizedHighlightRect, tolerance = ANNOTATION_OVERLAP_TOLERANCE): boolean {
  return left.left < right.left + right.width + tolerance
    && left.left + left.width > right.left - tolerance
    && left.top < right.top + right.height + tolerance
    && left.top + left.height > right.top - tolerance
}

/** Annotation mutations are deliberately incapable of crossing paper or page ownership. */
export function overlapsPageSelection(highlight: NativeHighlight, selection: PageSelectionIdentity): boolean {
  return highlight.paperId === selection.paperId
    && highlight.page === selection.page
    && highlight.rects.some(rect => selection.rects.some(selected => rectsOverlap(rect, selected)))
}

export function clampReaderPage(page: number, totalPages: number): number {
  return Math.max(1, Math.min(Math.max(1, totalPages), Math.round(page)))
}

export function clampReaderZoom(zoom: number): number {
  return Number(Math.max(READER_MIN_ZOOM, Math.min(READER_MAX_ZOOM, zoom)).toFixed(1))
}

export interface ProgrammaticScrollGuard {
  page: number
  until: number
  phase: 'seeking' | 'settling'
}

/**
 * During a bounded programmatic scroll, intermediate observer entries do not
 * own page state. Seeing the target releases the guard without echoing a page
 * change; expiry lets a user-interrupted manual scroll take over.
 */
export function arbitrateObservedPage(observedPage: number, guard: ProgrammaticScrollGuard | null, now: number): { accept: boolean; guard: ProgrammaticScrollGuard | null; stabilizePage: number | null } {
  if (!guard) return { accept: true, guard: null, stabilizePage: null }
  if (observedPage === guard.page) return { accept: false, guard: { page: guard.page, phase: 'settling', until: Math.max(guard.until, now + 250) }, stabilizePage: guard.page }
  if (now <= guard.until) return { accept: false, guard, stabilizePage: null }
  return { accept: true, guard: null, stabilizePage: null }
}

export interface DocumentOperationIdentity { generation: number; paperId: string }

export function ownsDocumentOperation(operation: DocumentOperationIdentity, active: DocumentOperationIdentity): boolean {
  return operation.generation === active.generation && operation.paperId === active.paperId
}

export interface ToolbarAnchor { x: number; top: number; bottom: number }
export interface ToolbarBounds { left: number; top: number; width: number; height: number }

export function placeSelectionToolbar(anchor: ToolbarAnchor, pane: ToolbarBounds, toolbar: { width: number; height: number }, gap = 10, padding = 8): { left: number; top: number; below: boolean; arrowLeft: number } {
  const relativeX = anchor.x - pane.left
  const halfWidth = toolbar.width / 2
  const minX = padding + halfWidth
  const maxX = Math.max(minX, pane.width - padding - halfWidth)
  const below = anchor.top - pane.top < toolbar.height + gap + padding
  const left = Math.max(minX, Math.min(maxX, relativeX))
  return {
    left,
    top: (below ? anchor.bottom : anchor.top) - pane.top + (below ? gap : -gap),
    below,
    arrowLeft: Math.max(12, Math.min(toolbar.width - 12, relativeX - (left - halfWidth))),
  }
}

export function shiftToolbarAnchorForScroll(anchor: ToolbarAnchor, delta: { x: number; y: number }): ToolbarAnchor {
  return { x: anchor.x - delta.x, top: anchor.top - delta.y, bottom: anchor.bottom - delta.y }
}

export function anchoredScrollTop(currentScrollTop: number, anchorTopBefore: number, anchorTopAfter: number): number {
  return currentScrollTop + anchorTopAfter - anchorTopBefore
}

export interface PageViewportMetric { page: number; top: number; bottom: number; height: number }

export function visiblePageFromMetrics(pages: PageViewportMetric[], root: { top: number; bottom: number; height: number }): number | null {
  const visible = pages.map(item => {
    const overlap = Math.max(0, Math.min(item.bottom, root.bottom) - Math.max(item.top, root.top))
    return { page: item.page, ratio: overlap / Math.max(1, Math.min(item.height, root.height)), distance: Math.abs(item.top - root.top) }
  }).filter(item => item.ratio > 0).sort((left, right) => right.ratio - left.ratio || left.distance - right.distance)[0]
  return visible?.page ?? null
}

export async function copyWithFallback(primary: () => Promise<void>, fallback: () => boolean): Promise<boolean> {
  try { await primary(); return true } catch { return fallback() }
}

export function mutationFailureCount(results: PromiseSettledResult<unknown>[]): number {
  return results.reduce((count, result) => count + (result.status === 'rejected' ? 1 : 0), 0)
}

/** Monotonic request ownership for fetch/refresh races. */
export class LatestRequestGate {
  private sequence = 0
  begin(): number { this.sequence += 1; return this.sequence }
  owns(token: number): boolean { return token === this.sequence }
  invalidate(): void { this.sequence += 1 }
}

export function annotationReconciliationError(actionError: string | null, reloadError: string | null): string | null {
  if (actionError && reloadError) return `标注操作失败：${actionError}；重新同步实际状态也失败：${reloadError}`
  if (actionError) return `标注操作失败：${actionError}；已重新同步实际状态。`
  if (reloadError) return `标注操作已完成，但无法确认最新状态：${reloadError}`
  return null
}
