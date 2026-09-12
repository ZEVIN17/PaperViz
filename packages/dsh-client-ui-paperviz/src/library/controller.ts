import type { LibraryDataSource, LibraryLoadState } from './domain.ts'

/**
 * A deliberately small disposable controller: it owns request state, while the
 * view owns only local filtering/selection.  It has no knowledge of fetch,
 * Supabase, React Router, or a DSH store.
 */
export class PaperVizLibraryController {
  #state: LibraryLoadState = { kind: 'loading' }
  #listeners = new Set<(state: LibraryLoadState) => void>()

  constructor(private readonly source: LibraryDataSource) {}

  get state(): LibraryLoadState { return this.#state }

  subscribe(listener: (state: LibraryLoadState) => void): () => void {
    this.#listeners.add(listener)
    listener(this.#state)
    return () => { this.#listeners.delete(listener) }
  }

  async refresh(): Promise<void> {
    this.setState({ kind: 'loading' })
    try {
      this.setState({ kind: 'ready', snapshot: await this.source.loadLibrary() })
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法加载论文库。'
      this.setState({ kind: 'error', message })
    }
  }

  private setState(state: LibraryLoadState): void {
    this.#state = state
    for (const listener of this.#listeners) listener(state)
  }
}
