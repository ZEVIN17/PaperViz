import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'

const timestamp = z.string().datetime()

export const nativeProjectRecord = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  color: z.string(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const nativePaperRecord = z.object({
  id: z.string(),
  title: z.string(),
  authors: z.string(),
  year: z.number().int(),
  projectId: z.string().optional(),
  filename: z.string(),
  assetId: z.string(),
  mediaType: z.literal('application/pdf'),
  size: z.number().int().nonnegative(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const nativeReaderPositionRecord = z.object({
  paperId: z.string(),
  page: z.number().int().positive(),
  zoom: z.number().positive(),
  updatedAt: timestamp,
})

/** Durable, page-bound translations. Short selection translations stay in the client cache. */
export const nativeTranslationRecord = z.object({
  id: z.string(),
  paperId: z.string(),
  page: z.number().int().positive(),
  sourceHash: z.string(),
  sourceText: z.string(),
  translatedText: z.string(),
  targetLanguage: z.literal('zh-CN'),
  mode: z.literal('page'),
  createdAt: timestamp,
})

/** A PDF text selection is stored in page-local percentages, never in screen pixels.
 * This makes annotations survive a viewport resize and the reader's persisted zoom. */
export const nativeHighlightRect = z.object({
  left: z.number().min(0).max(1), top: z.number().min(0).max(1),
  width: z.number().positive().max(1), height: z.number().positive().max(1),
})

export const nativeHighlightRecord = z.object({
  id: z.string(),
  paperId: z.string(),
  page: z.number().int().positive().default(1),
  text: z.string().default(''),
  rects: z.array(nativeHighlightRect).default([]),
  color: z.string().default('#ffe58f'),
  type: z.enum(['highlight', 'underline']).default('highlight'),
  annotation: z.string().default(''),
  createdAt: timestamp,
  updatedAt: timestamp.default('1970-01-01T00:00:00.000Z'),
})

/** Notes are plain text in the native domain. Quotes retain their PDF/page linkage. */
export const nativeNoteRecord = z.object({
  id: z.string(),
  paperId: z.string(),
  title: z.string().default('未命名笔记'),
  content: z.string().default(''),
  quoteText: z.string().default(''),
  quotePage: z.number().int().positive().nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp.default('1970-01-01T00:00:00.000Z'),
})

export const nativeReadingHistoryRecord = z.object({
  id: z.string(),
  paperId: z.string(),
  page: z.number().int().positive().default(1),
  zoom: z.number().positive().default(1),
  event: z.enum(['opened', 'position-saved']).default('position-saved'),
  createdAt: timestamp,
})

/**
 * Authoritative structured state for one local PaperViz plugin domain. PDF bytes
 * deliberately do not enter this JSON KV domain; their managed asset IDs do.
 */
export const paperVizNativeDomainSpec = defineDomain({
  name: 'paperviz_native',
  // v3 replaces Phase 3.5's reserved records with product schemas. Per-record
  // compatibility lets an existing v2 native domain open; zod defaults safely
  // promote its previously empty reservation records on their next write.
  version: 3,
  compatibleVersions: [2],
  layout: 'per-record',
  tables: {
    projects: domainTable<string, z.infer<typeof nativeProjectRecord>>(nativeProjectRecord),
    papers: domainTable<string, z.infer<typeof nativePaperRecord>>(nativePaperRecord),
    reader_positions: domainTable<string, z.infer<typeof nativeReaderPositionRecord>>(nativeReaderPositionRecord),
    translations: domainTable<string, z.infer<typeof nativeTranslationRecord>>(nativeTranslationRecord),
    notes: domainTable<string, z.infer<typeof nativeNoteRecord>>(nativeNoteRecord),
    highlights: domainTable<string, z.infer<typeof nativeHighlightRecord>>(nativeHighlightRecord),
    reading_history: domainTable<string, z.infer<typeof nativeReadingHistoryRecord>>(nativeReadingHistoryRecord),
  },
})

export type PaperVizNativeDomain = Domain<typeof paperVizNativeDomainSpec>
export type NativeProjectRecord = z.infer<typeof nativeProjectRecord>
export type NativePaperRecord = z.infer<typeof nativePaperRecord>
export type NativeReaderPositionRecord = z.infer<typeof nativeReaderPositionRecord>
export type NativeTranslationRecord = z.infer<typeof nativeTranslationRecord>
export type NativeHighlightRect = z.infer<typeof nativeHighlightRect>
export type NativeHighlightRecord = z.infer<typeof nativeHighlightRecord>
export type NativeNoteRecord = z.infer<typeof nativeNoteRecord>
export type NativeReadingHistoryRecord = z.infer<typeof nativeReadingHistoryRecord>
