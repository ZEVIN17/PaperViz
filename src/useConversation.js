import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { historyFor } from './chat-context'
import { call, uid, useApp } from './ui'
import { keyFor, preferenceOf, sessionTitle } from './entries'

const checkpointDue = (job) => performance.now() - job.checkpoint >= 1000

// Streams own a turn on a single paper and session. The active session can
// change while chunks arrive. Never use the active editor as the write target.
export function useConversation(book, visible) {
  const jobs = useRef(new Map()),
    shown = useRef(visible),
    frame = useRef(),
    mounted = useRef(false)
  const [version, bump] = useState(0)
  const { toast, lang, t } = useApp()
  const current = keyFor(book.current)
  // The original may acquire an unrelated newer edit while a turn is in
  // flight. Only follow a recovery created in this running editor, never an
  // imported conflictOf pointer or a matching question from another thread.
  useLayoutEffect(() => {
    book.onRecover.current = (from, to) => {
      const final = to.messages?.at(-1)
      const job = jobs.current.get(final?.request)
      if (!job || !final.partial || from.owner !== to.owner || keyFor(from) !== job.key) return
      job.row = to
      job.key = keyFor(to)
      job.detached = true
      job.threadId = undefined
    }
    return () => {
      book.onRecover.current = null
    }
  }, [])
  // Catch up before paint even when the provider pauses after the last delta.
  useLayoutEffect(() => {
    shown.current = visible
    if (visible)
      for (const stream of jobs.current.values())
        if (
          stream.key === current &&
          (stream.dirty || book.active.current.messages.at(-1)?.content !== stream.content)
        )
          publish(stream)
  }, [visible, current])
  function publish(job, done = false, error = '') {
    job.dirty = false
    const row = book.find(job.row),
      messages = row.messages
    const last = messages.at(-1)
    if (last?.request !== job.id || last.role !== 'assistant') return
    const answer = { ...last, content: job.content, model: job.model, partial: !done || !!error }
    const part = { messages: [...messages.slice(0, -1), answer], usage: job.usage }
    if (done) {
      part.threadId = error || job.compare || job.detached ? undefined : job.threadId
      part.lastError = error
    }
    // Commit checkpoints for recovery. Coalesce render-only deltas to one per frame.
    if (done || checkpointDue(job)) {
      job.checkpoint = performance.now()
      book.put(row, part)
    } else if (keyFor(book.active.current) === job.key) book.stage({ ...row, ...part })
  }
  function finish(job, e) {
    if (jobs.current.get(job.id) !== job) return
    jobs.current.delete(job.id)
    job.threadId = e.threadId || job.threadId
    publish(job, true, e.type === 'error' ? e.text || 'Stopped' : '')
    bump((n) => n + 1)
  }
  useEffect(() => {
    mounted.current = true
    const off = window.pv.watch((e) => {
      const job = jobs.current.get(e.id)
      if (!job) return
      if (e.type === 'done' || e.type === 'error') return finish(job, e)
      if (e.type === 'usage') job.usage = e.usage
      else if (e.type === 'delta') job.content += e.text
      else if (e.type === 'model') job.model = e.model || job.model
      else return
      job.dirty = true
      // Hidden replies still accumulate every delta and retain durable checkpoints.
      if (!shown.current || keyFor(book.active.current) !== job.key) {
        if (checkpointDue(job)) publish(job)
        return
      }
      if (!frame.current)
        frame.current = requestAnimationFrame(() => {
          frame.current = null
          if (!shown.current) return
          for (const stream of jobs.current.values())
            if (stream.dirty && keyFor(book.active.current) === stream.key) publish(stream)
        })
    })
    return () => {
      mounted.current = false
      off()
      cancelAnimationFrame(frame.current)
      for (const job of jobs.current.values()) {
        publish(job, true, t('回答已中断', 'Interrupted'))
        call('connect.stop', { id: job.id }).catch(() => {})
      }
      jobs.current.clear()
    }
  }, [])
  const running = Array.from(jobs.current.values()).find((job) => job.key === current)
  async function ask({
    question,
    material,
    scope,
    selection,
    page,
    c,
    config,
    sourcePages,
    compare,
    tableAligned,
  }) {
    const row = book.active.current
    if (!question.trim() || !material || [...jobs.current.values()].some((j) => j.key === keyFor(row)))
      return
    const preference = preferenceOf(c)
    if (scope === 'selection' && selection?.noSource) sourcePages = []
    const route = JSON.stringify([c.provider, c.model, c.binding])
    const same = row.route === route
    const historyStart = same ? row.historyStart || 0 : row.messages.length
    const threadId = same && !compare ? row.threadId : undefined
    const id = uid()
    const job = {
      id,
      key: keyFor(row),
      row,
      content: '',
      compare,
      model: c.modelLabel || c.model,
      threadId,
      checkpoint: performance.now(),
    }
    jobs.current.set(id, job)
    const user = {
      role: 'user',
      content: question,
      page,
      scope,
      compare,
      sourcePages,
      ...(scope === 'selection' ? { evidence: selection } : {}),
    }
    const response = {
      role: 'assistant',
      content: '',
      request: id,
      partial: true,
      scope,
      compare,
      page,
      sourcePages,
      provider: c.provider,
      model: job.model,
      effort: c.effort,
    }
    const saved = await book.put(
      row,
      {
        title: row.title || sessionTitle(question),
        route,
        preference,
        historyStart,
        threadId,
        draft: '',
        draftPage: null,
        scrollTop: null,
        lastError: '',
        usage: undefined,
        messages: [...row.messages, user, response],
      },
      { failureDraft: question, failurePage: scope === 'page' ? page : null },
    )
    if (!mounted.current || !jobs.current.has(id)) return
    if (!saved) {
      jobs.current.delete(id)
      const current = book.active.current
      if (keyFor(current) === job.key && !current.draft && current.messages.at(-1)?.request === id)
        book.stage({ ...current, draft: question, draftPage: scope === 'page' ? page : null })
      bump((n) => n + 1)
      return
    }
    try {
      await call('connect.ask', {
        id,
        chat: row.id,
        paper: row.owner,
        page,
        scope,
        compare,
        tableAligned,
        sourcePages,
        preference,
        expected: {
          provider: c.provider,
          model: c.model,
          effort: c.effort,
          base: config[c.provider]?.base,
          protocol: c.protocol,
          binding: c.binding,
        },
        question,
        context:
          compare ||
          scope === 'whole' ||
          scope === 'readable' ||
          scope === 'related' ||
          (scope === 'selection' &&
            (selection?.noSource || sourcePages?.length === 0 || sourcePages?.length > 1)) ||
          material.startsWith('[p. ' + page + ']')
            ? material
            : '[p. ' + page + '] ' + material,
        image: scope === 'selection' ? selection?.image : undefined,
        lang,
        threadId,
        history: compare ? [] : historyFor(row, historyStart),
      })
    } catch (e) {
      finish(job, { type: 'error', text: e.message })
    }
  }
  function stop() {
    if (!running) return
    finish(running, { type: 'error', text: t('已停止', 'Stopped') })
    call('connect.stop', { id: running.id }).catch(toast)
  }
  return { busy: running?.id, ask, stop }
}

// Scroll state is per session, including when a pane is hidden and shown again.
export function useChatScroll(book, visible) {
  const log = useRef(),
    sticky = useRef(true),
    timer = useRef(),
    pending = useRef(null)
  const chat = book.current,
    key = keyFor(chat)
  function flush() {
    clearTimeout(timer.current)
    const v = pending.current
    pending.current = null
    if (!v) return
    const row = book.find(v.row)
    if (row.stamp && !row.deletedAt && (row.scrollTop ?? null) !== v.top)
      book.put(row, { scrollTop: v.top }, { keepDate: true })
  }
  useLayoutEffect(() => {
    const node = log.current
    if (!visible) return
    sticky.current = !Number.isFinite(chat.scrollTop)
    node.scrollTop = sticky.current ? node.scrollHeight : chat.scrollTop
    return flush
  }, [key, visible])
  useLayoutEffect(() => {
    if (visible && sticky.current) log.current.scrollTop = log.current.scrollHeight
  }, [chat.messages, visible])
  function onScroll(e) {
    const el = e.currentTarget
    if (!visible || !el.clientHeight) return
    sticky.current = el.scrollHeight - el.clientHeight - el.scrollTop < 12
    pending.current = { row: chat, top: sticky.current ? null : el.scrollTop }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 180)
  }
  return {
    log,
    onScroll,
    bottom: () => {
      clearTimeout(timer.current)
      pending.current = null
      sticky.current = true
    },
  }
}
