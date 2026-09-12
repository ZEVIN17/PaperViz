import type { LibraryDataSource, LibraryPaper, LibrarySnapshot } from '../library/domain.ts'

export interface NativeLibraryDataSource extends LibraryDataSource {
  importPdf: (file: File) => Promise<LibraryPaper>
}

async function responseJson<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>
  const payload = await response.json().catch(() => null) as { error?: unknown } | null
  throw new Error(typeof payload?.error === 'string' ? payload.error : `本地 PaperViz 服务不可用（${String(response.status)}）。`)
}

/** Browser-safe adapter for the PaperViz host service. It has no auth or storage dependency. */
export const nativeLibraryDataSource: NativeLibraryDataSource = {
  async loadLibrary(): Promise<LibrarySnapshot> {
    return responseJson<LibrarySnapshot>(await fetch('/paperviz/library', { cache: 'no-store' }))
  },
  async importPdf(file: File): Promise<LibraryPaper> {
    if (file.type && file.type !== 'application/pdf') throw new Error('请选择 PDF 文件。')
    const response = await fetch('/paperviz/import', {
      method: 'POST', body: file,
      headers: { 'x-paperviz-filename': encodeURIComponent(file.name), 'x-paperviz-title': encodeURIComponent(file.name.replace(/\.pdf$/i, '')) },
    })
    return (await responseJson<{ paper: LibraryPaper }>(response)).paper
  },
}
