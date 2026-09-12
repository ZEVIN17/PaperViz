/** Deliberately DSH-free reading context. This is the boundary the Reader owns. */
export interface PaperContext {
  paperId: string
  title: string
  currentPage: number
  totalPages: number
  currentPageText: string | null
  selectedText: string | null
  readerPosition: { page: number; zoom: number }
}

export interface AssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  status?: 'streaming' | 'interrupted' | 'error'
}

export interface AssistantRuntime {
  ask: (context: PaperContext, question: string, onUpdate: (content: string) => void) => Promise<string>
  cancel: () => Promise<void>
}
