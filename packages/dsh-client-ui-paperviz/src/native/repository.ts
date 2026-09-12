import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import type { PaperVizNativeDomain } from './domain.ts'
import type { NativePaperRecord } from './domain.ts'
import type { NativeTranslationRecord } from './domain.ts'
import type { NativeHighlightRecord, NativeHighlightRect, NativeNoteRecord, NativeReadingHistoryRecord } from './domain.ts'

export interface NativeLibraryPaper {
  id: string
  title: string
  authors: string
  year: number
  type: string
  progress: number
  projectId?: string
  status: 'ready'
  createdAt: string
}

export interface NativeLibraryProject {
  id: string
  title: string
  subtitle: string
  color: string
}

export interface NativeLibrarySnapshot {
  papers: NativeLibraryPaper[]
  projects: NativeLibraryProject[]
}

export interface NativeReaderPaper {
  id: string
  title: string
  assetId: string
}

export interface NativeReaderPosition {
  paperId: string
  page: number
  zoom: number
}

export interface NativePageTranslation {
  id: string
  paperId: string
  page: number
  sourceHash: string
  sourceText: string
  translatedText: string
  targetLanguage: 'zh-CN'
  mode: 'page'
  createdAt: string
}

export interface NativeHighlight {
  id: string; paperId: string; page: number; text: string; rects: NativeHighlightRect[]; color: string; type: 'highlight' | 'underline'; annotation: string; createdAt: string; updatedAt: string
}

export interface NativeNote {
  id: string; paperId: string; title: string; content: string; quoteText: string; quotePage: number | null; createdAt: string; updatedAt: string
}

export interface NativeReadingHistoryEvent {
  id: string; paperId: string; page: number; zoom: number; event: 'opened' | 'position-saved'; createdAt: string
}

export interface ImportPdfInput {
  filename: string
  title?: string
  bytes: Uint8Array
}

const PDF_SIGNATURE = '%PDF-'

function titleFromFilename(filename: string): string {
  return filename.replace(/\.pdf$/i, '').trim() || '未命名论文'
}

/** Host-side repository: the only component that knows DSH records and asset paths. */
export class PaperVizNativeRepository {
  constructor(private readonly domain: PaperVizNativeDomain, private readonly assetRoot: string) {}

  async listLibrary(): Promise<NativeLibrarySnapshot> {
    const projects = [...this.domain.table('projects').entries()]
      .map(([, project]) => ({ id: project.id, title: project.title, subtitle: project.subtitle, color: project.color }))
      .sort((left, right) => left.title.localeCompare(right.title))
    const papers = [...this.domain.table('papers').entries()]
      .map(([, paper]) => this.toLibraryPaper(paper))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    return { projects, papers }
  }

  async importPdf(input: ImportPdfInput): Promise<NativeLibraryPaper> {
    if (!input.filename.toLowerCase().endsWith('.pdf') || input.bytes.byteLength < PDF_SIGNATURE.length
      || Buffer.from(input.bytes.subarray(0, PDF_SIGNATURE.length)).toString('ascii') !== PDF_SIGNATURE) {
      throw new Error('请选择有效的 PDF 文件。')
    }
    const id = randomUUID()
    const now = new Date().toISOString()
    const filename = basename(input.filename).replace(/[\0/\\]/g, '_') || 'paper.pdf'
    const record: NativePaperRecord = {
      id,
      title: input.title?.trim() || titleFromFilename(filename),
      authors: '',
      year: new Date().getFullYear(),
      filename,
      assetId: id,
      mediaType: 'application/pdf',
      size: input.bytes.byteLength,
      createdAt: now,
      updatedAt: now,
    }
    await mkdir(this.assetRoot, { recursive: true, mode: 0o700 })
    const finalPath = this.assetPath(id)
    const stagingPath = `${finalPath}.${randomUUID()}.tmp`
    try {
      await writeFile(stagingPath, input.bytes, { mode: 0o600, flag: 'wx' })
      await rename(stagingPath, finalPath)
      await this.domain.table('papers').put(id, record)
    } catch (error) {
      // The only possible orphan is a newly-created private file. A later
      // explicit cleanup/migration can inspect it; never claim an unwritten DB record.
      throw error
    }
    return this.toLibraryPaper(record)
  }

  getReaderPaper(paperId: string): NativeReaderPaper | undefined {
    const paper = this.domain.table('papers').get(paperId)
    return paper && { id: paper.id, title: paper.title, assetId: paper.assetId }
  }

  async readPdfAsset(assetId: string): Promise<Uint8Array | undefined> {
    if (!/^[a-f0-9-]{36}$/i.test(assetId)) return undefined
    try { return await readFile(this.assetPath(assetId)) } catch { return undefined }
  }

  getReaderPosition(paperId: string): NativeReaderPosition | null {
    const position = this.domain.table('reader_positions').get(paperId)
    return position ? { paperId: position.paperId, page: position.page, zoom: position.zoom } : null
  }

  async saveReaderPosition(position: NativeReaderPosition): Promise<void> {
    if (!this.domain.table('papers').get(position.paperId)) throw new Error('论文不存在。')
    const now = new Date().toISOString()
    await this.domain.table('reader_positions').put(position.paperId, { ...position, updatedAt: now })
    await this.recordReadingEvent({ paperId: position.paperId, page: position.page, zoom: position.zoom, event: 'position-saved', createdAt: now })
  }

  async recordReadingEvent(input: Omit<NativeReadingHistoryEvent, 'id'>): Promise<NativeReadingHistoryEvent> {
    if (!this.domain.table('papers').get(input.paperId)) throw new Error('论文不存在。')
    const record: NativeReadingHistoryRecord = { id: randomUUID(), ...input }
    await this.domain.table('reading_history').put(record.id, record)
    return { ...record }
  }

  listRecentHistory(limit = 20): NativeReadingHistoryEvent[] {
    return [...this.domain.table('reading_history').entries()].map(([, event]) => ({ ...event }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, Math.max(1, Math.min(limit, 100)))
  }

  listHighlights(paperId: string, page?: number): NativeHighlight[] {
    return [...this.domain.table('highlights').entries()].map(([, item]) => ({ ...item }))
      .filter(item => item.paperId === paperId && (page === undefined || item.page === page))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  async createHighlight(input: Omit<NativeHighlight, 'id' | 'createdAt' | 'updatedAt'>): Promise<NativeHighlight> {
    if (!this.domain.table('papers').get(input.paperId)) throw new Error('论文不存在。')
    if (!input.text.trim() || input.rects.length === 0) throw new Error('请选择 PDF 中的文本后再高亮。')
    const now = new Date().toISOString()
    const record: NativeHighlightRecord = { id: randomUUID(), ...input, text: input.text.trim(), createdAt: now, updatedAt: now }
    await this.domain.table('highlights').put(record.id, record)
    return { ...record }
  }

  async deleteHighlight(id: string): Promise<void> { await this.domain.table('highlights').delete(id) }

  listNotes(paperId: string): NativeNote[] {
    return [...this.domain.table('notes').entries()].map(([, item]) => ({ ...item }))
      .filter(item => item.paperId === paperId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async createNote(input: Omit<NativeNote, 'id' | 'createdAt' | 'updatedAt'>): Promise<NativeNote> {
    if (!this.domain.table('papers').get(input.paperId)) throw new Error('论文不存在。')
    const now = new Date().toISOString()
    const record: NativeNoteRecord = { id: randomUUID(), ...input, createdAt: now, updatedAt: now }
    await this.domain.table('notes').put(record.id, record)
    return { ...record }
  }

  async updateNote(id: string, update: Pick<NativeNote, 'title' | 'content'>): Promise<NativeNote> {
    const previous = this.domain.table('notes').get(id)
    if (!previous) throw new Error('笔记不存在。')
    const record: NativeNoteRecord = { ...previous, ...update, updatedAt: new Date().toISOString() }
    await this.domain.table('notes').put(id, record)
    return { ...record }
  }

  async deleteNote(id: string): Promise<void> { await this.domain.table('notes').delete(id) }

  getPageTranslation(paperId: string, page: number, sourceHash: string): NativePageTranslation | null {
    const record = this.domain.table('translations').get(`${paperId}:${page}:${sourceHash}:zh-CN`)
    return record ? { ...record } : null
  }

  async savePageTranslation(input: Omit<NativePageTranslation, 'id' | 'createdAt'>): Promise<NativePageTranslation> {
    if (!this.domain.table('papers').get(input.paperId)) throw new Error('论文不存在。')
    const id = `${input.paperId}:${input.page}:${input.sourceHash}:zh-CN`
    const record: NativeTranslationRecord = { ...input, id, createdAt: new Date().toISOString() }
    await this.domain.table('translations').put(id, record)
    return { ...record }
  }

  private assetPath(assetId: string): string { return resolve(this.assetRoot, `${assetId}.pdf`) }

  private toLibraryPaper(paper: NativePaperRecord): NativeLibraryPaper {
    return {
      id: paper.id, title: paper.title, authors: paper.authors, year: paper.year,
      type: 'PDF', progress: this.domain.table('reader_positions').get(paper.id)?.page ?? 0,
      ...(paper.projectId ? { projectId: paper.projectId } : {}), status: 'ready', createdAt: paper.createdAt,
    }
  }
}
