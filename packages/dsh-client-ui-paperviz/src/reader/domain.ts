/** Product reader state, deliberately independent of routes, REST, Supabase, and DSH. */
export interface ReaderPaper {
  id: string
  title: string
  pdfUrl: string
}

export interface ReaderPosition {
  paperId: string
  page: number
  zoom: number
}

/** The sole data boundary consumed by the shared reader core. */
export interface ReaderDataSource {
  getPaper: (paperId: string) => Promise<ReaderPaper>
  getPosition?: (paperId: string) => Promise<ReaderPosition | null>
  savePosition?: (position: ReaderPosition) => Promise<void>
}

export type ReaderLoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; paper: ReaderPaper; position: ReaderPosition }
  | { kind: 'error'; message: string }
