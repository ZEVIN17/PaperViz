import type { ReaderDataSource, ReaderPaper, ReaderPosition } from '../reader/domain.ts'

async function json<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>
  const payload = await response.json().catch(() => null) as { error?: unknown } | null
  throw new Error(typeof payload?.error === 'string' ? payload.error : '本地 PaperViz 服务不可用。')
}

/** Reader adapter over the host-owned native repository and its managed assets. */
export const nativeReaderDataSource: ReaderDataSource = {
  async getPaper(paperId: string): Promise<ReaderPaper> {
    const library = await json<{ papers: Array<{ id: string; title: string }> }>(await fetch('/paperviz/library', { cache: 'no-store' }))
    const paper = library.papers.find(item => item.id === paperId)
    if (!paper) throw new Error('这篇论文不存在或已被移除。')
    return { id: paper.id, title: paper.title, pdfUrl: `/paperviz/assets/${encodeURIComponent(paper.id)}` }
  },
  async getPosition(paperId: string): Promise<ReaderPosition | null> {
    return (await json<{ position: ReaderPosition | null }>(await fetch(`/paperviz/reader-position?paperId=${encodeURIComponent(paperId)}`, { cache: 'no-store' }))).position
  },
  async savePosition(position: ReaderPosition): Promise<void> {
    const response = await fetch('/paperviz/reader-position', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(position) })
    if (!response.ok) await json<never>(response)
  },
}
