export interface NormalizedHighlightRect { left: number; top: number; width: number; height: number }
export interface NativeHighlight { id: string; paperId: string; page: number; text: string; rects: NormalizedHighlightRect[]; color: string; type: 'highlight' | 'underline'; annotation: string; createdAt: string }
export interface NativeNote { id: string; paperId: string; title: string; content: string; quoteText: string; quotePage: number | null; createdAt: string; updatedAt: string }

async function json<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>
  const payload = await response.json().catch(() => null) as { error?: unknown } | null
  throw new Error(typeof payload?.error === 'string' ? payload.error : '本地 PaperViz 服务不可用。')
}

export const nativeAnnotationDataSource = {
  async recordOpened(paperId: string, page: number, zoom: number): Promise<void> {
    const response = await fetch('/paperviz/reading-history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paperId, page, zoom, event: 'opened' }) })
    if (!response.ok) await json<never>(response)
  },
  async listHighlights(paperId: string, page?: number): Promise<NativeHighlight[]> {
    const query = new URLSearchParams({ paperId })
    if (page !== undefined) query.set('page', String(page))
    return (await json<{ highlights: NativeHighlight[] }>(await fetch(`/paperviz/highlights?${query.toString()}`, { cache: 'no-store' }))).highlights
  },
  async createHighlight(input: Omit<NativeHighlight, 'id' | 'createdAt'>): Promise<NativeHighlight> {
    return (await json<{ highlight: NativeHighlight }>(await fetch('/paperviz/highlights', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }))).highlight
  },
  async deleteHighlight(id: string): Promise<void> {
    const response = await fetch(`/paperviz/highlights?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) await json<never>(response)
  },
  async listNotes(paperId: string): Promise<NativeNote[]> {
    return (await json<{ notes: NativeNote[] }>(await fetch(`/paperviz/notes?paperId=${encodeURIComponent(paperId)}`, { cache: 'no-store' }))).notes
  },
  async createNote(input: Omit<NativeNote, 'id' | 'createdAt' | 'updatedAt'>): Promise<NativeNote> {
    return (await json<{ note: NativeNote }>(await fetch('/paperviz/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }))).note
  },
  async updateNote(id: string, title: string, content: string): Promise<NativeNote> {
    return (await json<{ note: NativeNote }>(await fetch('/paperviz/notes', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, title, content }) }))).note
  },
  async deleteNote(id: string): Promise<void> {
    const response = await fetch(`/paperviz/notes?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) await json<never>(response)
  },
}
