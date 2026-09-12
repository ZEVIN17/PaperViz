import type { ReaderDataSource, ReaderLoadState, ReaderPosition } from './domain.ts'
import { clampReaderZoom } from './contracts.ts'

/** Owns reader data and in-memory reading position; the shell only owns navigation. */
export class PaperVizReaderController {
  private listeners = new Set<(state: ReaderLoadState) => void>()
  private stateValue: ReaderLoadState = { kind: 'loading' }
  private queuedPosition: ReaderPosition | null = null
  private positionWriter: Promise<void> | null = null
  private readonly dataSource: ReaderDataSource
  private readonly paperId: string

  constructor(dataSource: ReaderDataSource, paperId: string) {
    this.dataSource = dataSource
    this.paperId = paperId
  }

  get state(): ReaderLoadState { return this.stateValue }

  subscribe(listener: (state: ReaderLoadState) => void): () => void {
    this.listeners.add(listener)
    listener(this.stateValue)
    return () => this.listeners.delete(listener)
  }

  async load(): Promise<void> {
    this.setState({ kind: 'loading' })
    try {
      const [paper, savedPosition] = await Promise.all([
        this.dataSource.getPaper(this.paperId),
        this.dataSource.getPosition?.(this.paperId) ?? Promise.resolve(null),
      ])
      this.setState({
        kind: 'ready',
        paper,
        position: savedPosition
          ? { paperId: paper.id, page: Math.max(1, Math.round(savedPosition.page)), zoom: clampReaderZoom(savedPosition.zoom) }
          : { paperId: paper.id, page: 1, zoom: 1 },
      })
    } catch (error) {
      this.setState({ kind: 'error', message: error instanceof Error ? error.message : '无法加载这篇论文' })
    }
  }

  async savePosition(position: ReaderPosition): Promise<void> {
    if (this.stateValue.kind !== 'ready') return
    this.setState({ ...this.stateValue, position })
    this.queuedPosition = position
    if (!this.positionWriter) this.positionWriter = this.flushPositionWrites()
    await this.positionWriter
  }

  /** Serialize/coalesce writes so a slow older request cannot overwrite a newer page. */
  private async flushPositionWrites(): Promise<void> {
    try {
      while (this.queuedPosition) {
        const next = this.queuedPosition
        this.queuedPosition = null
        await this.dataSource.savePosition?.(next)
      }
    } finally {
      this.positionWriter = null
      if (this.queuedPosition) this.positionWriter = this.flushPositionWrites()
    }
  }

  private setState(state: ReaderLoadState): void {
    this.stateValue = state
    this.listeners.forEach(listener => listener(state))
  }
}
