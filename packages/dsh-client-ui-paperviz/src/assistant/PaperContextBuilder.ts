import type { PaperContext } from './domain.ts'

export interface PaperContextInput {
  paperId: string
  title: string
  currentPage: number
  totalPages: number
  currentPageText?: string | null
  selectedText?: string | null
  zoom: number
}

/** Normalizes transient Reader data without knowing anything about DSH prompts. */
export function buildPaperContext(input: PaperContextInput): PaperContext {
  return {
    paperId: input.paperId,
    title: input.title.trim() || 'Untitled paper',
    currentPage: input.currentPage,
    totalPages: input.totalPages,
    currentPageText: compact(input.currentPageText),
    selectedText: compact(input.selectedText),
    readerPosition: { page: input.currentPage, zoom: input.zoom },
  }
}

export function buildPaperPrompt(context: PaperContext, question: string): string {
  const evidence = [
    `Paper: ${context.title} (PaperViz local id: ${context.paperId})`,
    `Reader position: page ${context.currentPage} of ${context.totalPages}; zoom ${Math.round(context.readerPosition.zoom * 100)}%.`,
    context.selectedText ? `Selected text:\n${context.selectedText}` : null,
    context.currentPageText ? `Current page text:\n${context.currentPageText}` : 'Current page text is unavailable.',
  ].filter((part): part is string => part !== null).join('\n\n')
  return `You are PaperViz's reading assistant. Answer the reader's question using the supplied paper context. Be explicit when the context is insufficient. Preserve mathematical notation using Markdown/LaTex delimiters where helpful. Do not claim source citations that are not in the context.\n\n${evidence}\n\nReader question:\n${question.trim()}`
}

function compact(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\s+/g, ' ').trim()
  return normalized ? normalized.slice(0, 12_000) : null
}
