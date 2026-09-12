import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { NativeHighlight, NativeNote, NativePageTranslation, PaperVizNativeRepository } from './repository.ts'

const MAX_IMPORT_BYTES = 100 * 1024 * 1024

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += bytes.byteLength
    if (total > MAX_IMPORT_BYTES) throw new Error('PDF 文件超过 100 MiB 限制。')
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

function header(req: IncomingMessage, key: string): string | undefined {
  const value = req.headers[key]
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return undefined
  try { return decodeURIComponent(raw) } catch { return raw }
}

/** Register the narrow local API between the browser client adapter and host repository. */
export function registerPaperVizNativeRoutes(
  register: (route: { kind: 'exact' | 'prefix'; path: string; handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void> }) => () => void,
  repository: PaperVizNativeRepository,
): Array<() => void> {
  return [
    register({ kind: 'exact', path: '/paperviz/library', handler: async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
      sendJson(res, 200, await repository.listLibrary())
    } }),
    register({ kind: 'exact', path: '/paperviz/import', handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
      try {
        const filename = header(req, 'x-paperviz-filename') || 'paper.pdf'
        const title = header(req, 'x-paperviz-title')
        sendJson(res, 201, { paper: await repository.importPdf({ filename, ...(title ? { title } : {}), bytes: await readBody(req) }) })
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : '无法导入 PDF。' })
      }
    } }),
    register({ kind: 'exact', path: '/paperviz/reader-position', handler: async (req, res) => {
      if (req.method === 'GET') {
        const paperId = new URL(req.url || '', 'http://localhost').searchParams.get('paperId') || ''
        return sendJson(res, 200, { position: repository.getReaderPosition(paperId) })
      }
      if (req.method !== 'PUT') return sendJson(res, 405, { error: 'method-not-allowed' })
      try {
        const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as { paperId?: unknown; page?: unknown; zoom?: unknown }
        if (typeof parsed.paperId !== 'string' || typeof parsed.page !== 'number' || typeof parsed.zoom !== 'number'
          || !Number.isInteger(parsed.page) || !Number.isFinite(parsed.zoom) || parsed.page < 1 || parsed.zoom <= 0) throw new Error('阅读位置无效。')
        await repository.saveReaderPosition({ paperId: parsed.paperId, page: parsed.page, zoom: parsed.zoom })
        sendJson(res, 204, {})
      } catch (error) { sendJson(res, 400, { error: error instanceof Error ? error.message : '无法保存阅读位置。' }) }
    } }),
    register({ kind: 'exact', path: '/paperviz/reading-history', handler: async (req, res) => {
      if (req.method === 'GET') {
        const limit = Number(new URL(req.url || '', 'http://localhost').searchParams.get('limit') || '20')
        return sendJson(res, 200, { events: repository.listRecentHistory(Number.isFinite(limit) ? limit : 20) })
      }
      if (req.method === 'POST') {
        try {
          const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as Record<string, unknown>
          if (typeof parsed.paperId !== 'string' || typeof parsed.page !== 'number' || !Number.isInteger(parsed.page) || parsed.page < 1
            || typeof parsed.zoom !== 'number' || !Number.isFinite(parsed.zoom) || parsed.zoom <= 0 || parsed.event !== 'opened') throw new Error('阅读事件无效。')
          return sendJson(res, 201, { event: await repository.recordReadingEvent({ paperId: parsed.paperId, page: parsed.page, zoom: parsed.zoom, event: 'opened', createdAt: new Date().toISOString() }) })
        } catch (error) { return sendJson(res, 400, { error: error instanceof Error ? error.message : '无法记录阅读事件。' }) }
      }
      return sendJson(res, 405, { error: 'method-not-allowed' })
    } }),
    register({ kind: 'exact', path: '/paperviz/highlights', handler: async (req, res) => {
      const query = new URL(req.url || '', 'http://localhost').searchParams
      if (req.method === 'GET') {
        const paperId = query.get('paperId') || ''
        const pageRaw = query.get('page')
        const page = pageRaw === null ? undefined : Number(pageRaw)
        if (!paperId || (page !== undefined && (!Number.isInteger(page) || page < 1))) return sendJson(res, 400, { error: '高亮查询无效。' })
        return sendJson(res, 200, { highlights: repository.listHighlights(paperId, page) })
      }
      if (req.method === 'POST') {
        try {
          const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as Record<string, unknown>
          if (typeof parsed.paperId !== 'string' || typeof parsed.page !== 'number' || !Number.isInteger(parsed.page) || parsed.page < 1
            || typeof parsed.text !== 'string' || !Array.isArray(parsed.rects) || typeof parsed.color !== 'string' || typeof parsed.annotation !== 'string'
            || (parsed.type !== 'highlight' && parsed.type !== 'underline')) throw new Error('高亮记录无效。')
          return sendJson(res, 201, { highlight: await repository.createHighlight(parsed as Omit<NativeHighlight, 'id' | 'createdAt' | 'updatedAt'>) })
        } catch (error) { return sendJson(res, 400, { error: error instanceof Error ? error.message : '无法保存高亮。' }) }
      }
      if (req.method === 'DELETE') {
        const id = query.get('id') || ''
        if (!id) return sendJson(res, 400, { error: '缺少高亮 ID。' })
        await repository.deleteHighlight(id)
        return sendJson(res, 204, {})
      }
      return sendJson(res, 405, { error: 'method-not-allowed' })
    } }),
    register({ kind: 'exact', path: '/paperviz/notes', handler: async (req, res) => {
      const query = new URL(req.url || '', 'http://localhost').searchParams
      if (req.method === 'GET') {
        const paperId = query.get('paperId') || ''
        if (!paperId) return sendJson(res, 400, { error: '笔记查询无效。' })
        return sendJson(res, 200, { notes: repository.listNotes(paperId) })
      }
      if (req.method === 'POST') {
        try {
          const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as Record<string, unknown>
          if (typeof parsed.paperId !== 'string' || typeof parsed.title !== 'string' || typeof parsed.content !== 'string'
            || typeof parsed.quoteText !== 'string' || !(typeof parsed.quotePage === 'number' || parsed.quotePage === null)) throw new Error('笔记记录无效。')
          return sendJson(res, 201, { note: await repository.createNote(parsed as Omit<NativeNote, 'id' | 'createdAt' | 'updatedAt'>) })
        } catch (error) { return sendJson(res, 400, { error: error instanceof Error ? error.message : '无法保存笔记。' }) }
      }
      if (req.method === 'PATCH') {
        try {
          const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as Record<string, unknown>
          if (typeof parsed.id !== 'string' || typeof parsed.title !== 'string' || typeof parsed.content !== 'string') throw new Error('笔记更新无效。')
          return sendJson(res, 200, { note: await repository.updateNote(parsed.id, { title: parsed.title, content: parsed.content }) })
        } catch (error) { return sendJson(res, 400, { error: error instanceof Error ? error.message : '无法更新笔记。' }) }
      }
      if (req.method === 'DELETE') {
        const id = query.get('id') || ''
        if (!id) return sendJson(res, 400, { error: '缺少笔记 ID。' })
        await repository.deleteNote(id)
        return sendJson(res, 204, {})
      }
      return sendJson(res, 405, { error: 'method-not-allowed' })
    } }),
    register({ kind: 'exact', path: '/paperviz/translations/page', handler: async (req, res) => {
      if (req.method === 'GET') {
        const query = new URL(req.url || '', 'http://localhost').searchParams
        const paperId = query.get('paperId') || ''
        const page = Number(query.get('page'))
        const sourceHash = query.get('sourceHash') || ''
        if (!paperId || !Number.isInteger(page) || page < 1 || !sourceHash) return sendJson(res, 400, { error: '翻译查询无效。' })
        return sendJson(res, 200, { translation: repository.getPageTranslation(paperId, page, sourceHash) })
      }
      if (req.method !== 'PUT') return sendJson(res, 405, { error: 'method-not-allowed' })
      try {
        const parsed = JSON.parse(Buffer.from(await readBody(req)).toString('utf8')) as Record<string, unknown>
        if (typeof parsed.paperId !== 'string' || typeof parsed.page !== 'number' || !Number.isInteger(parsed.page) || parsed.page < 1
          || typeof parsed.sourceHash !== 'string' || typeof parsed.sourceText !== 'string' || typeof parsed.translatedText !== 'string'
          || parsed.targetLanguage !== 'zh-CN' || parsed.mode !== 'page') throw new Error('翻译记录无效。')
        sendJson(res, 200, { translation: await repository.savePageTranslation(parsed as Omit<NativePageTranslation, 'id' | 'createdAt'>) })
      } catch (error) { sendJson(res, 400, { error: error instanceof Error ? error.message : '无法保存翻译。' }) }
    } }),
    register({ kind: 'prefix', path: '/paperviz/assets', handler: async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method-not-allowed' })
      const assetId = new URL(req.url || '', 'http://localhost').pathname.split('/').at(-1) || ''
      const bytes = await repository.readPdfAsset(assetId)
      if (!bytes) return sendJson(res, 404, { error: 'not-found' })
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': String(bytes.byteLength), 'cache-control': 'private, max-age=31536000, immutable' })
      res.end(bytes)
    } }),
  ]
}

/** Kept here so every host deployment resolves exactly the same plugin-private root. */
export function paperVizAssetRoot(): string { return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'paperviz', 'assets', 'v1') }
