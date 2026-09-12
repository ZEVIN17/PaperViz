import { useEffect, useRef, useState } from 'react'
import { nativeAnnotationDataSource, type NativeNote } from '../client/nativeAnnotationDataSource.ts'
import type { PaperContext } from '../assistant/index.ts'
import css from './ReaderView.module.css'
import { LatestRequestGate } from './contracts.ts'

/** Deliberately plain-text editor: durable notes do not depend on the old web editor's HTML/Tiptap format. */
export interface NoteQuote { text: string; page: number }

export function NotesPanel({ context, quote, onQuoteConsumed }: { context: PaperContext; quote: NoteQuote | null; onQuoteConsumed: () => void }) {
  const [notes, setNotes] = useState<NativeNote[]>([])
  const [active, setActive] = useState<NativeNote | null>(null)
  const [title, setTitle] = useState('未命名笔记')
  const [content, setContent] = useState('')
  const [pendingQuote, setPendingQuote] = useState('')
  const [pendingQuotePage, setPendingQuotePage] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const paperGenerationRef = useRef(0)
  const requestsRef = useRef(new LatestRequestGate())
  const refresh = async (paperId: string, generation: number): Promise<boolean> => {
    const token = requestsRef.current.begin()
    try {
      const next = await nativeAnnotationDataSource.listNotes(paperId)
      if (paperGenerationRef.current !== generation || !requestsRef.current.owns(token)) return false
      setNotes(next.filter(note => note.paperId === paperId))
      return true
    } catch (e) {
      if (paperGenerationRef.current === generation && requestsRef.current.owns(token)) setError(e instanceof Error ? e.message : '无法加载笔记。')
      return false
    }
  }
  useEffect(() => {
    const paperId = context.paperId
    const generation = ++paperGenerationRef.current
    requestsRef.current.invalidate()
    setNotes([]); setActive(null); setTitle('未命名笔记'); setContent(''); setPendingQuote(''); setPendingQuotePage(null); setError(null)
    void refresh(paperId, generation)
    return () => { paperGenerationRef.current += 1; requestsRef.current.invalidate() }
  }, [context.paperId])
  useEffect(() => {
    if (!quote) return
    setActive(null); setTitle(`引用笔记 · P${quote.page}`); setContent(`> ${quote.text}\n\n`); setPendingQuote(quote.text); setPendingQuotePage(quote.page); onQuoteConsumed()
  }, [onQuoteConsumed, quote])
  const select = (note: NativeNote): void => { if (note.paperId === context.paperId) { setActive(note); setTitle(note.title); setContent(note.content); setPendingQuote(''); setPendingQuotePage(null) } }
  const create = (): void => { setActive(null); setTitle('未命名笔记'); setContent(''); setPendingQuote(''); setPendingQuotePage(null) }
  const save = (): void => {
    setError(null)
    const paperId = context.paperId
    const generation = paperGenerationRef.current
    const ownedActive = active?.paperId === paperId ? active : null
    const quoteText = ownedActive?.quoteText || pendingQuote
    const quotePage = ownedActive?.quotePage ?? (quoteText ? pendingQuotePage ?? context.currentPage : null)
    const action = ownedActive ? nativeAnnotationDataSource.updateNote(ownedActive.id, title, content) : nativeAnnotationDataSource.createNote({ paperId, title: title.trim() || '未命名笔记', content, quoteText, quotePage })
    void action.then(async note => {
      if (paperGenerationRef.current !== generation || note.paperId !== paperId) return
      setActive(note); setPendingQuote(''); setPendingQuotePage(null); await refresh(paperId, generation)
    }).catch(e => { if (paperGenerationRef.current === generation) setError(e instanceof Error ? e.message : '无法保存笔记。') })
  }
  const remove = (): void => {
    if (!active || active.paperId !== context.paperId) return
    const paperId = context.paperId; const generation = paperGenerationRef.current
    void nativeAnnotationDataSource.deleteNote(active.id).then(async () => { if (paperGenerationRef.current === generation) { create(); await refresh(paperId, generation) } }).catch(e => { if (paperGenerationRef.current === generation) setError(e instanceof Error ? e.message : '无法删除笔记。') })
  }
  return <section className={`${css.featurePanel} ${css.notesPanel}`} aria-label="灵感便笺">
    <p className={css.eyebrow}>Notes</p><h2>灵感便笺</h2>{error && <p className={css.panelError} role="alert">{error}</p>}
    <div className={css.noteList}><button type="button" onClick={create}>＋ 新建笔记</button>{notes.map(note => <button key={note.id} type="button" className={active?.id === note.id ? css.activeNote : ''} onClick={() => select(note)}>{note.title}<small>{note.quotePage ? `引用 P${note.quotePage}` : '普通笔记'}</small></button>)}</div>
    <label>标题<input value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label>内容<textarea value={content} placeholder="记录你的研究发现…" onChange={e => setContent(e.target.value)} /></label>
    {active?.quoteText && <blockquote className={css.noteQuote}>P{active.quotePage} · {active.quoteText}</blockquote>}
    <div className={css.noteActions}><button type="button" onClick={save}>保存</button>{active && <button type="button" className={css.dangerButton} onClick={remove}>删除</button>}</div>
  </section>
}
