/**
 * PaperViz's library-facing domain.  This deliberately describes product data,
 * rather than the REST, Supabase, router, or DSH host that happens to supply it.
 */
export interface LibraryPaper {
  id: string
  title: string
  authors: string
  year: number
  type: string
  progress: number
  projectId?: string
  status: 'uploading' | 'processing' | 'ready' | 'failed'
  createdAt: string
}

export interface LibraryProject {
  id: string
  title: string
  subtitle: string
  color: string
}

export interface LibrarySnapshot {
  papers: LibraryPaper[]
  projects: LibraryProject[]
}

/** The only data boundary consumed by the shared library UI/controller. */
export interface LibraryDataSource {
  loadLibrary: () => Promise<LibrarySnapshot>
}

export type LibraryLoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; snapshot: LibrarySnapshot }
  | { kind: 'error'; message: string }

export const PAPER_VIZ_DEFAULT_PROJECT_COLOR = '#C69C6D'
