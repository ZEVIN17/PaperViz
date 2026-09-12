import type { TranslationResult } from './domain.ts'

async function body<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>
  const json = await response.json().catch(() => null) as { error?: unknown } | null
  throw new Error(typeof json?.error === 'string' ? json.error : '本地翻译存储不可用。')
}

export const nativePageTranslationStore = {
  async get(paperId: string, page: number, sourceHash: string): Promise<TranslationResult | null> {
    const query = new URLSearchParams({ paperId, page: String(page), sourceHash })
    return (await body<{ translation: TranslationResult | null }>(await fetch(`/paperviz/translations/page?${query}`, { cache: 'no-store' }))).translation
  },
  async save(result: TranslationResult): Promise<void> {
    const response = await fetch('/paperviz/translations/page', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(result) })
    if (!response.ok) await body<never>(response)
  },
}
