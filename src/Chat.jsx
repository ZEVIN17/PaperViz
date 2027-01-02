import React, { useState, useMemo, useRef, useEffect } from 'react'
import { Plus, RefreshCw, Send, Square, MessagesSquare, X } from 'lucide-react'
import { useApp, Btn, Picker, call, uid } from './ui'
import { useReading } from './reading-context'
import { Compare } from './Compare'
import { Discussion } from './Discussion'
import { Transcript } from './ChatTurn'
import { noteTurn, textScope } from './chat-context'
import { ChatGreeting } from './ChatGreeting'
import { multiPageText, selectionPages } from './selection-pages'
import { useEntries } from './EntryGate'
import { useConversation, useChatScroll } from './useConversation'
import { History, HistoryButton } from './History'
import { routeFor, preferenceOf, branchChat, text } from './entries'
import { selectEvidence } from './research'
import { ModelButton, providerName, reason } from './AgentSetup'

import { recoverChats } from './chat-recovery'
export { recoverChats }

export function Chat({ initial, partial }) {
  const { id, panel, focus, page, pages, go, sendTo } = useReading(),
    { config, settings, t, lang, toast, lib } = useApp()
  const [restored] = useState(() => {
    const data = recoverChats(initial)
    return { ...data, entries: data.entries.map((r) => ({ ...r, owner: id })) }
  })
  const book = useEntries('chat', restored.entries, partial)
  const { current: chat, browse, library, active } = book
  const { busy, ask: submit, stop } = useConversation(book, panel === 'chat' && !library)
  const { log, onScroll, bottom } = useChatScroll(book, panel === 'chat' && !library)
  const question = text(chat.draft),
    selection = chat.selection,
    scope = chat.scope || 'page'
  const [verified, verify] = useState(null)
  const comparing = scope === 'compare'
  const canCompare =
    verified?.value === chat.compare &&
    !!chat.compare &&
    verified?.page === page &&
    verified?.lib === lib.papers
  const usage = chat.usage,
    error = text(chat.lastError)
  const c = routeFor(config, chat.preference)
  const input = useRef(),
    last = useRef()
  function change(part) {
    const row = active.current
    return book.put(row, { preference: row.preference || preferenceOf(config), ...part })
  }
  // Page questions refer to the page on which the draft began. Scrolling
  // to inspect another page must not silently replace the source at send.
  const draftPage =
    (scope === 'page' || comparing) && question.trim() && Number.isSafeInteger(chat.draftPage) && chat.draftPage > 0
      ? chat.draftPage
      : null
  const moved = draftPage !== null && draftPage !== page
  const Q = (draft, from = draftPage || page) =>
    change({ draft, draftPage: (scope === 'page' || comparing) && draft.trim() ? from : null })
  const S = (scope, part = {}) =>
    change({
      ...part,
      scope,
      draftPage: scope === 'page' && question.trim() ? page : null,
    })
  useEffect(() => {
    if (focus?.target !== 'chat' || !focus.text || focus.request === last.current) return
    last.current = focus.request
    browse(false)
    const row = active.current
    const { text, source, image, imageScope, page, y, rects, pageBreaks, derived, noSource } = focus
    const sourcePages = selectionPages(focus, pages.length)
    change({
      scope: 'selection',
      draftPage: null,
      selection: {
        text,
        source,
        image,
        imageScope,
        imageQuestion: image && focus.figureQuestion ? focus.question : undefined,
        page,
        y,
        rects,
        sourcePages,
        pageBreaks,
        derived,
        noSource,
      },
      draft: row.draft?.trim() ? row.draft : focus.question || '',
    })
  }, [focus])
  const related = useMemo(
    () => (scope === 'related' ? selectEvidence(pages, question, page) : null),
    [scope, pages, question, page],
  )
  const selectedPages = useMemo(() => selectionPages(selection, pages.length), [selection, pages.length])
  const selectedMaterial = useMemo(() => {
    if (!text(selection?.text)) return ''
    return selectedPages.length > 1 ? multiPageText(selection, selectedPages, lang) : selection.text
  }, [selection, selectedPages, lang])
  const singlePage = scope === 'page' ? page : null
  const coverage = useMemo(() => textScope(pages, scope, singlePage), [pages, scope, singlePage])
  const material =
    comparing && !canCompare
      ? ''
      : scope === 'selection'
        ? selectedMaterial
        : scope === 'related'
          ? related.context
          : (coverage?.material ?? pages[page - 1]?.body)
  const pg = scope === 'selection' ? selection?.page : page
  async function openDesktop(){
    // Explicit handoff. Never include context, conversation history or attachments.
    try {
      await navigator.clipboard.writeText(question.trim())
      await call('connect.openAntigravity')
      toast(t('已复制问题，请在桌面版粘贴。','Question copied. Paste it into Desktop.'))
    } catch(error){ toast(error) }
  }
  function ask(q) {
    if (moved || !material || !q.trim() || busy) return
    if (c.changed)
      return toast(t('连接已变更，请重新选择模型', 'Connection changed. Choose a model for this chat.'))
    if (!c.ready) return settings('ai')
    if (scope === 'selection' && selection?.image && c.capabilities?.vision === false)
      return toast(t('当前模型不支持图像，请更换模型', 'Choose a model with image support.'))
    bottom()
    submit({
      question: q,
      material,
      scope,
      selection,
      compare: comparing ? chat.compare : undefined,
      tableAligned: related?.tableAligned,
      page: pg,
      c,
      config,
      sourcePages:
        scope === 'whole'
          ? undefined
          : scope === 'readable'
            ? coverage.included
            : scope === 'selection'
              ? selectedPages
              : related?.pages || [pg],
    })
  }
  function keep(messages) {
    const turns = messages.filter((m) => m.content && !m.partial).map((m) => noteTurn(m, pages.length, t))
    if (turns.length) sendTo('note', { turns, text: turns[0].text, page: turns[0].page || page })
  }
  const actions = useRef()
  React.useLayoutEffect(() => {
    actions.current = {
      go,
      keep,
      branch: (i) => book.create(branchChat(chat, i, uid(), t('分支 · ', 'Branch · '))),
    }
  })
  const { lastQ, hasAnswer, hasHistory, total } = useMemo(
    () => ({
      total: chat.messages.reduce((n, m) => n + (m.role === 'user' ? 1 : 0), 0),
      lastQ: chat.messages.findLast((m) => m.role === 'user'),
      hasAnswer: chat.messages.some((m) => m.role === 'assistant' && !m.partial),
      hasHistory: chat.messages.some((m) => m.scope !== 'compare' && !m.partial),
    }),
    [chat.messages],
  )
  const welcome = panel === 'chat' && !library && !chat.messages.length && !error
  const same = chat.route === JSON.stringify([c.provider, c.model, c.binding])
  return (
    <div className="pane records-pane" hidden={panel !== 'chat'}>
      {library && <History kind="chat" visible={panel === 'chat'} book={book} />}
      <div className="records-content" hidden={library}>
        <div className="controls entry-head">
          <HistoryButton kind="chat" book={book} />
          <Btn
            icon={Plus}
            label={t('新对话', 'New chat')}
            onClick={() => {
              book.create()
              input.current?.focus()
            }}
          />
          <span className="grow" />
          {book.status === '!' && !book.failed.length && (
            <small data-save="failed">{t('未保存', 'Unsaved')}</small>
          )}
          {hasAnswer && (
            <Btn
              icon={MessagesSquare}
              label={t('保存完整讨论到便笺', 'Keep discussion in notes')}
              disabled={!!busy}
              onClick={() => keep(chat.messages)}
            />
          )}
          <ModelButton disabled={!!busy} route={c} select={(preference) => change({ preference })} />
        </div>
        {c.changed && (
          <div className="warn" role="status">
            {t(
              '已暂停发送。请重新核对本会话的连接和模型。',
              'Sending paused. Check this conversation’s connection and model.',
            )}
          </div>
        )}
        {restored.warnings > 0 && (
          <div className="controls" role="status" data-chat-recovery>
            <small className="grow pa-wordage">
              {t(
                '部分对话无法完整读取，原记录已保留。请先备份并检查书库。继续已恢复的对话将另存副本。',
                'Some chats could only be read in part. Originals are intact. Back up and check your library. Continuing a recovered chat saves a copy.',
              )}
            </small>
            <Btn onClick={() => settings('general')}>{t('备份设置', 'Backup settings')}</Btn>
          </div>
        )}
        <div
          className={welcome ? 'chat scroll chat-start' : 'chat scroll'}
          role="log"
          aria-label={t('研读对话', 'Reading conversation')}
          aria-busy={!!busy}
          ref={log}
          onScroll={onScroll}
          tabIndex={0}
        >
          {welcome && <ChatGreeting />}
          <Transcript
            key={chat.id}
            messages={chat.messages}
            pageCount={pages.length}
            busy={!!busy}
            actions={actions}
          />
          {error && <p role="alert">{reason(error, t)}</p>}
          {!busy && lastQ?.content && (error || chat.messages.at(-1)?.partial) && (
            <Btn
              icon={RefreshCw}
              onClick={() => {
                if (!question.trim())
                  Q(lastQ.content, lastQ.scope === 'page' && lastQ.page ? lastQ.page : page)
                input.current?.focus()
              }}
            >
              {t('编辑后重试', 'Edit and retry')}
            </Btn>
          )}
        </div>
        <div className="composer">
          <div className="row wrap">
            <Picker
              label={t('提问范围', 'Scope')}
              options={{
                ...(selection ? { selection: t('选区', 'Selection') } : {}),
                page: t('当前页', 'Page'),
                related: t('相关页', 'Related pages'),
                whole: t('全文文字', 'Full text'),
                ...(scope === 'readable' && { readable: t('仅含文字页', 'Text pages only') }),
                compare: t('对照摘录', 'Compare sources'),
              }}
              value={scope}
              onChange={(scope) => S(scope)}
            />
            {total >= 2 && panel === 'chat' && !library && (
              <Discussion
                key={chat.id}
                messages={chat.messages}
                total={total}
                count={pages.length}
                log={log}
              />
            )}
            <small>{usage?.totalTokens ? usage.totalTokens + ' tokens' : ''}</small>
          </div>
          {comparing && (
            <Compare
              key={chat.id}
              page={page}
              value={chat.compare}
              onVerified={verify}
              onChange={(compare) => change({ compare })}
            />
          )}
          {coverage?.pending.length > 0 ? (
            <small className="pv-text-gaps" role="status">
              {t('正在索引，尚未就绪', 'Indexing pages')} · p. {coverage.pending.slice(0, 4).join(', ')}
              {coverage.pending.length > 4 ? '…' : ''}
            </small>
          ) : coverage && (coverage.missing.length > 0 || scope === 'readable') ? (
            <div className="pv-text-gaps" role="status">
              {scope === 'readable' && (
                <span>
                  {t('将发送含文字页', 'Sending text pages')} · {coverage.included.length}/{pages.length}
                </span>
              )}
              {coverage.missing.length > 0 && (
                <span>
                  {t('无文字', 'No text')} · p. {coverage.missing.slice(0, 4).join(', ')}
                  {coverage.missing.length > 4 ? '…' : ''}
                </span>
              )}
              {coverage.missing.length > 0 && scope !== 'page' && (
                <Btn onClick={() => go(coverage.missing[0])}>
                  {t('查看', 'View')} p. {coverage.missing[0]}
                </Btn>
              )}
              {scope === 'whole' && coverage.included.length > 0 && (
                <Btn onClick={() => S('readable')}>
                  {t(
                    '改用有文字的 ' + coverage.included.length + ' 页',
                    'Use ' + coverage.included.length + ' text pages',
                  )}
                </Btn>
              )}
              {(scope === 'page' || !coverage.included.length) && (
                <span>{t('可识别此页或框选图像提问。', 'Use OCR or ask about an image crop.')}</span>
              )}
            </div>
          ) : null}
          {related && (
            <small className="related-sources">
              {related.pages.length
                ? 'p. ' + related.pages.join(', ')
                : t('暂无可用页', 'No indexed pages')}
              {related.partial && t(' · 最多 3 个已索引页', ' · Up to 3 indexed pages')}
            </small>
          )}
          {scope === 'selection' && material && (
            <p className="pa-selection">
              <Btn
                icon={X}
                label={t('移除引用', 'Clear reference')}
                onClick={() => S('page', { selection: undefined })}
              />
              {selection.noSource && (
                <strong>{t('查词结果，无论文出处', 'Lookup without a paper source')} · </strong>
              )}
              {selectedPages.length > 1 && !selection.image && (
                <strong>
                  {'pp. ' +
                    selectedPages.slice(0, 6).join(', ') +
                    (selectedPages.length > 6 ? '…' : '') +
                    ' · '}
                </strong>
              )}
              {material.slice(0, 140)}
              {material.length > 140 ? '…' : ''}
            </p>
          )}
          {scope==='selection'&&selection?.image&&(
            <div className="pv-text-gaps" role="status">
              {c.capabilities?.vision===false ? <span>{t('当前模型只支持文字。','This model accepts text only.')}</span>
                : c.capabilities?.vision==null && <span>{t('尚未确认模型支持图片。','Image support unknown.')}</span>}
              {selection.text.replace(/\[p\. \d+\]/g,'').trim()&&
                <Btn onClick={()=>{change({selection:{...selection,image:undefined,imageScope:undefined},
                    ...(question===selection.imageQuestion ? {draft:t(
                      '请只根据图注与原文解释图表的作用及上下游关系。注明页码，缺失的视觉信息请标为未知。',
                      'Use only the caption and cited text to explain the figure and its connections. Cite pages and mark visual details as unknown.'
                    )}:{})})
                  input.current?.focus()}}>
                  {t('移除图片，保留文字','Keep text only')}
                </Btn>}
              {c.capabilities?.vision!==true&&<Btn onClick={()=>settings('ai')}>{t('更换模型','Change model')}</Btn>}
            </div>
          )}
          {moved && (
            <div className="pv-text-gaps" role="status">
              <span>
                {t('草稿写于', 'Draft started on')} p. {draftPage}
              </span>
              {draftPage <= pages.length && (
                <Btn onClick={() => go(draftPage)}>{t('回到原页', 'Return to page')}</Btn>
              )}
              <Btn onClick={() => Q(question, page)}>
                {t('改用', 'Use')} p. {page}
              </Btn>
            </div>
          )}
          <textarea
            ref={input}
            aria-label={t('输入问题', 'Ask a question')}
            placeholder={t('输入问题…', 'Ask a question…')}
            value={question}
            onChange={(e) => Q(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(question)
              }
            }}
          />
          {!busy && !c.ready && config.installed?.agyDesktop && question.trim() && (
            <Btn onClick={openDesktop}>{t('仅复制问题并打开 Antigravity','Copy question only & open Antigravity')}</Btn>
          )}
          <div className="row">
            <small className="grow pa-wordage">
              {c.ready ? providerName(c.provider, t) : t('尚未连接', 'Not connected')} ·{' '}
              {(material?.length || 0) + (comparing && canCompare ? chat.compare.text.length : 0)}{' '}
              {t('字', 'chars')}
              {!comparing && same && hasHistory ? t(' + 本次对话', ' + this conversation') : ''}
              {scope === 'selection' && selection?.image
                ? ' + ' +
                  ({
                    page: t('整页图像', 'page image'),
                    figure: t('原图', 'figure'),
                    region: t('局部图像', 'image crop'),
                  }[selection.imageScope] || t('图像', 'image'))
                : ''}
            </small>
            {busy ? (
              <Btn icon={Square} onClick={stop}>
                {t('停止', 'Stop')}
              </Btn>
            ) : (
              <Btn
                className="primary"
                icon={Send}
                disabled={moved || !material || !question.trim() || c.changed || (scope==='selection'&&!!selection?.image&&c.capabilities?.vision===false)}
                onClick={() => ask(question)}
              >
                {t('提问', 'Ask')}
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
