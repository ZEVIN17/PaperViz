import { useEffect, useMemo, useRef, useState } from 'react'
import type { AssistantMessage, AssistantRuntime, PaperContext } from './domain.ts'
import { DSHRequestCancelledError } from '../client/dshTurn.ts'
import css from '../reader/ReaderView.module.css'

export function AssistantPanel({ context, runtime }: { context: PaperContext; runtime: AssistantRuntime | null }) {
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const requestTokenRef = useRef(0)
  const mountedRef = useRef(true)
  const activeRequestRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    requestTokenRef.current += 1
    setMessages([]); setQuestion(''); setBusy(false)
    return () => {
      mountedRef.current = false
      requestTokenRef.current += 1
      if (activeRequestRef.current) void runtime?.cancel().catch(() => undefined)
      activeRequestRef.current = false
    }
  }, [context.paperId, runtime])
  const selectionQuestion = useMemo(() => context.selectedText ? '解释所选文本' : '', [context.selectedText])
  const send = async (preset?: string): Promise<void> => {
    const content = (preset ?? question).trim()
    if (!content || !runtime || busy) return
    const paperId = context.paperId
    const requestToken = ++requestTokenRef.current
    const ownsRequest = (): boolean => mountedRef.current && requestTokenRef.current === requestToken && context.paperId === paperId
    const assistantId = `${Date.now()}-assistant`
    setMessages(previous => [...previous, { id: `${Date.now()}-user`, role: 'user', content }, { id: assistantId, role: 'assistant', content: '', status: 'streaming' }])
    setQuestion('')
    setBusy(true)
    activeRequestRef.current = true
    try {
      const final = await runtime.ask(context, content, update => { if (ownsRequest()) setMessages(previous => previous.map(message => message.id === assistantId ? { ...message, content: update, status: 'streaming' } : message)) })
      if (ownsRequest()) setMessages(previous => previous.map(message => message.id === assistantId ? { ...message, content: final } : message))
    } catch (error) {
      const cancelled = error instanceof DSHRequestCancelledError
      if (ownsRequest()) setMessages(previous => previous.map(message => message.id === assistantId ? { ...message, content: error instanceof Error ? error.message : 'DSH AI 请求失败。', status: cancelled ? 'interrupted' : 'error' } : message))
    } finally {
      if (ownsRequest()) { setBusy(false); activeRequestRef.current = false }
    }
  }
  return <div className={css.featurePanel}>
    <p className={css.eyebrow}>DSH AI · current page</p><h2>研读助手</h2>
    <p className={css.contextSummary}>页 {context.currentPage}/{context.totalPages}{context.selectedText ? ' · 已包含所选文本' : ' · 使用当前页文本'}</p>
    {!runtime && <p className={css.pdfError} role="alert">DSH AI 会话未就绪。请先在 DSH 打开一个可用会话。</p>}
    <div className={css.assistantMessages} aria-live="polite">{messages.map(message => <article className={message.role === 'user' ? css.userMessage : css.assistantMessage} key={message.id}><strong>{message.role === 'user' ? '你' : 'PaperViz AI'}</strong><MarkdownText value={message.content || '正在生成…'} />{message.status === 'streaming' && <span className={css.streaming}>生成中</span>}</article>)}</div>
    {selectionQuestion && <button type="button" className={css.assistantAction} disabled={busy || !runtime} onClick={() => { void send(selectionQuestion) }}>解释所选文本</button>}
    <form className={css.assistantComposer} onSubmit={event => { event.preventDefault(); void send() }}><textarea value={question} disabled={busy || !runtime} onChange={event => setQuestion(event.target.value)} placeholder="问问当前页面…" aria-label="向研读助手提问" /><div><button type="submit" disabled={busy || !runtime || !question.trim()}>发送</button>{busy && <button type="button" onClick={() => { void runtime?.cancel() }}>停止</button>}</div></form>
  </div>
}

/** Safe, dependency-free Markdown subset; TeX remains intact for the host font/math renderer. */
function MarkdownText({ value }: { value: string }) { return <p className={css.markdownText}>{value}</p> }
