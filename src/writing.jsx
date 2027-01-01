import { usePrintIntent } from './print-intent'
import { sliceText } from '../desktop/slice-text.cjs'
import React, { useEffect, useState, useRef, useLayoutEffect } from 'react'
import {
  Plus,
  Bold,
  Italic,
  Underline,
  Highlighter,
  Quote,
  Image,
  Trash2,
  FileDown,
  History,
  BookOpen,
  MoreHorizontal,
} from 'lucide-react'
import DOMPurify from 'dompurify'
import Turndown from 'turndown'
import { useApp, call, Btn, Modal, Picker, escape, asURL } from './ui'
import { useReading } from './reading-context'
import { useEntries } from './EntryGate'
import { History as HistoryView, HistoryButton } from './History'
import { keyFor, text } from './entries'
import { usePaperMirror, mirrorLabel } from './usePaperMirror'
import { revealMatch } from './note-match'
import { quoteHTML } from './note-quote'
import { Revisions } from './Revisions'
import { VaultAdditions } from './VaultAdditions'
import { AgentDraft } from './AgentDraft'
const clean = (h) =>
  DOMPurify.sanitize(String(h || ''), {
    ALLOWED_TAGS: [
      'h1',
      'h2',
      'h3',
      'b',
      'strong',
      'p',
      'i',
      'em',
      'br',
      'blockquote',
      'a',
      'div',
      'span',
      'font',
      'mark',
      'img',
      'u',
      'code',
      'pre',
      's',
      'ul',
      'li',
      'ol',
    ],
    ALLOWED_ATTR: [
      'href',
      'src',
      'color',
      'size',
      'style',
      'data-y',
      'data-page',
      'data-block',
      'contenteditable',
      'alt',
    ],
    ALLOWED_URI_REGEXP: /^paperviz:\/\/open\/[a-f0-9]{64}\?page=/,
  })
const td = new Turndown({ headingStyle: 'atx' })
td.keep(['u', 'mark'])
const url = (id, s) =>
  'paperviz://open/' +
  id +
  '?page=' +
  s.page +
  '&text=' +
  encodeURIComponent(sliceText(s.source ?? s.text ?? '', 0, 220))
export function Notes({ initial, partial }) {
  const { paper, id, page, panel, go, focus } = useReading(),
    { t, settings, toast, config, followNoteSource } = useApp()
  const valid = initial.filter((row) => typeof row.html === 'string')
  const book = useEntries('note', valid, partial)
  const { current: note, status: state, library, browse, active } = book
  const [written, Written] = useState('')
  const mirror = usePaperMirror(note.owner)
  const [additions, showAdditions] = useState(null)
  const hasEdits = mirror?.state === 'synced' && mirror.external && !!mirror.note
  const [more, E] = useState(false),
    [preview, V] = useState(),
    [revisions, R] = useState([]),
    [rev, H] = useState(false)
  const printIntent = usePrintIntent('note', panel === 'note' && !more && !library)
  const editor = useRef(),
    file = useRef(),
    last = useRef(),
    sheet = useRef(),
    previous = useRef(),
    replacing = useRef(false),
    positions = useRef(new Map())
  const name = text(note.title) || t('阅读便笺', 'Reading notes')
  const key = keyFor(note),
    foreign = note.owner !== id
  const ownerName = foreign ? note.ownerTitle : paper.title
  const sourcePage = foreign ? 1 : page
  const update = (part) => book.put(active.current, part)
  const links = Array.isArray(note.linkedPapers) ? note.linkedPapers : []
  const linked = links.includes(id)
  function association(attach) {
    return { linkedPapers: attach ? [...new Set([...links, id])] : links.filter((p) => p !== id) }
  }
  function input(quotation) {
    const connect = quotation === true && foreign && !linked
    const snapshot = replacing.current
    replacing.current = false
    const html = clean(editor.current.innerHTML)
    // execCommand may already have fired a synchronous input event.
    if (html === active.current.html && !connect) return Promise.resolve(true)
    return book.put(active.current, { html, ...(connect ? association(true) : {}) }, { snapshot })
  }
  function replacingSelection() {
    const range = getSelection()
    return (
      !!range &&
      !range.isCollapsed &&
      editor.current.contains(range.anchorNode) &&
      editor.current.contains(range.focusNode)
    )
  }
  useLayoutEffect(() => {
    const el = editor.current
    replacing.current = false
    const capture = (e) => {
      // A cut or a replacement can erase a complete paragraph in one edit.
      // Do not create a revision for each turn of an input method.
      replacing.current = !e.isComposing && replacingSelection()
    }
    el.addEventListener('beforeinput', capture)
    return () => el.removeEventListener('beforeinput', capture)
  }, [key])
  useLayoutEffect(() => {
    const container = sheet.current
    const moved = note.conflictOf && previous.current === note.owner + '/' + note.conflictOf
    if (!moved || clean(editor.current.innerHTML) !== note.html) {
      editor.current.innerHTML = clean(note.html)
      container.scrollTop = positions.current.get(key) || 0
    }
    previous.current = key
    E(false)
    Written('')
    showAdditions(null)
    V(null)
    H(false)
    return () => positions.current.set(key, container.scrollTop)
  }, [key, book.reselection])
  const matched = useRef(false)
  useLayoutEffect(() => {
    const target = paper.jump?.noteMatch
    if (matched.current || !target || target.id !== note.id || target.owner !== note.owner || library || panel !== 'note') return
    matched.current = true
    return revealMatch(editor.current, sheet.current, target.q)
  }, [key, library, panel])
  const mirrorState = mirrorLabel(mirror, t)
  async function showRevisions() {
    try {
      const entries = await call('revisions', { paper: note.owner, id: note.id })
      if (keyFor(active.current) === key) {
        R(entries)
        H(true)
      }
    } catch (e) {
      toast(e)
    }
  }
  async function insertImage(f) {
    if (!f || !['image/png', 'image/jpeg', 'image/webp'].includes(f.type))
      return toast(t('请选择 PNG、JPEG 或 WebP。', 'Choose a PNG, JPEG or WebP file.'))
    const target = active.current
    try {
      const image = await asURL(f)
      // A slow decode must never insert into a newly selected paper or editor.
      if (keyFor(active.current) === keyFor(target) && editor.current && panel === 'note' && !library) {
        cmd('insertImage', image)
      } else if (editor.current) {
        const prior = book.find(target)
        await book.put(prior, {
          html: clean(prior.html + '<p><img alt="Figure" src="' + escape(image) + '"></p>'),
        })
      } else toast(t('图片未添加，请重新选择。', 'Image not added. Select it again.'))
    } catch (e) {
      toast(e)
    }
  }
  function insert(s, proposal) {
    const h = clean(quoteHTML(id, s, escape, url))
    const link = h.includes('<a ')
    function reveal() {
      const el = editor.current?.lastElementChild
      if (el && !el.closest('[hidden]')) {
        editor.current.focus()
        getSelection().collapse(el, 0)
        el.scrollIntoView({ block: 'nearest' })
      }
    }
    if (proposal) {
      const html = clean(editor.current.innerHTML + h)
      const part = { html, ...(link && foreign && !linked ? association(true) : {}) }
      return book.put(active.current, part, {
        adopt: proposal,
        reveal: () => {
          if (!editor.current) return
          editor.current.insertAdjacentHTML('beforeend', h)
          reveal()
        },
      })
    }
    editor.current.insertAdjacentHTML('beforeend', h)
    const saved = input(link)
    reveal()
    return saved
  }
  useEffect(() => {
    if (panel === 'note' && focus?.target === 'note' && focus.request !== last.current) {
      if (library) {
        browse(false)
        return
      }
      last.current = focus.request
      if (focus.notebook) book.choose(book.find(focus.notebook))
      else insert(focus)
    }
  }, [panel, focus, library])
  const cmd = (k, v) => {
    editor.current.focus()
    replacing.current = (k === 'insertText' || k === 'insertImage') && replacingSelection()
    document.execCommand(k, false, v)
    input()
  }
  const body = () => td.turndown(clean(editor.current.innerHTML))
  useEffect(() => {
    if (!more || panel !== 'note' || library) return
    return () => {
      call('print.discard', { kind: 'note' }).catch(() => {})
    }
  }, [more, panel, library])
  async function exportNote(pdf) {
    const source = url(note.owner, { page: sourcePage, text: '' }),
      stem = ownerName + ' - ' + name
    let data = pdf
      ? {
          bytes: await call('print', {
            html:
              '<h1>' +
              escape(name) +
              '</h1><p>' +
              escape(ownerName) +
              '</p>' +
              clean(editor.current.innerHTML),
          }),
        }
      : {
          text:
            '# ' +
            name +
            '\n\n[' +
            ownerName +
            ' · p. ' +
            sourcePage +
            '](' +
            source +
            ')\n\n' +
            body() +
            '\n',
        }
    if (await call('export', { name: stem + (pdf ? '.pdf' : '.md'), ...data }))
      toast(t('已导出', 'Exported'))
    E(false)
  }
  async function vault() {
    if (!config.vault) {
      settings('vault')
      return
    }
    const target = active.current
    const result = await call('connect.preview', {
      paper: note.owner,
      id: note.id,
      title: ownerName,
      body: body(),
      page: sourcePage,
      // A note can contain a translation, a private title or model prose.
      // The heading links to the page. Individual quotations carry their own source.
      text: '',
    })
    if (target !== active.current) return
    V({ ...result, stamp: target.stamp })
    E(false)
  }
  return (
    <div hidden={panel !== 'note'} className="pane notebook records-pane">
      {library && <HistoryView kind="note" visible={panel === 'note'} book={book} mirror={mirror} />}
      <div className="records-content" hidden={library}>
        <div className="controls entry-head">
          <HistoryButton kind="note" book={book} />
          <Btn icon={Plus} label={t('新便笺', 'New note')} onClick={() => book.create()} />
          <span className="grow" />
          <small
            data-save={state === '!' ? 'failed' : undefined}
            aria-label={state === '!' ? t('保存失败', 'Save failed') : undefined}
          >
            {state}
          </small>
          {written && config.vault && (
            <Btn
              label={t('在 Obsidian 打开', 'Open in Obsidian')}
              onClick={() => call('connect.obsidian', { note: written })}
            >
              ↗
            </Btn>
          )}
          <Btn
            className="secondary mirror-label"
            label={hasEdits ? t('查看外部修改', 'View external edits') : 'Obsidian'}
            onClick={() => {
              if (hasEdits)
                return showAdditions({ paper: note.owner, note: mirror.note, vault: config.vault })
              if (!config.mirror) return vault().catch(toast)
              if (mirror?.state === 'synced' && mirror.note)
                return call('connect.obsidian', { note: mirror.note }).catch(toast)
              settings('vault')
            }}
          >
            {mirrorState || 'Obsidian'}
          </Btn>
          <Btn
            {...printIntent}
            icon={MoreHorizontal}
            active={more}
            onClick={() => {
              if (!more) call('print.prepare', { kind: 'note' }).catch(() => {})
              E(!more)
            }}
            label={t('导出与历史', 'Export and history')}
          />
        </div>
        {more && (
          <div className="controls">
            {config.mirror && (
              <Btn onClick={() => vault().catch(toast)}>{t('写入指定笔记', 'Send to another note')}</Btn>
            )}
            <Btn icon={FileDown} onClick={() => exportNote(false)}>
              Markdown
            </Btn>
            <Btn icon={FileDown} onClick={() => exportNote(true)}>
              PDF
            </Btn>
            <Btn icon={History} label={t('修订历史', 'Revisions')} onClick={showRevisions} />
            <Btn
              icon={Trash2}
              label={t('删除便笺', 'Delete note')}
              onClick={() => {
                if (!confirm(t('删除此便笺？', 'Delete this note?'))) return
                E(false)
                book.organize(note, { deletedAt: Date.now() })
              }}
            />
          </div>
        )}
        {foreign && (
          <div className="linked-note">
            <BookOpen size={14} />
            <span>
              {linked ? t('跨论文便笺', 'Linked note') : t('来源', 'From')} · {ownerName}
            </span>
            <Btn onClick={() => update(association(!linked))}>
              {linked ? t('取消关联', 'Unlink') : t('关联本篇', 'Link to this paper')}
            </Btn>
            <Btn
              onClick={() => {
                const local = book.all.current.find((r) => r.owner === id && !r.archived && !r.deletedAt)
                book.choose(local || book.blank(), { smooth: false })
              }}
            >
              {t('回本篇', 'This paper')}
            </Btn>
          </div>
        )}
        {note.conflictOf && (
          <div className="linked-note" role="status" data-recovery={note.conflictOf}>
            <span>
              {state === '!'
                ? t('修改尚未写入书库', 'Changes have not reached the library')
                : t('当前为恢复副本', 'Editing a recovery copy')}
            </span>
            <Btn onClick={() => book.browse(true)}>{t('查看列表', 'Review notes')}</Btn>
          </div>
        )}
        {valid.length !== initial.length && (
          <p className="warn" role="status">
            {t('有便笺无法读取，已保留原始记录。', 'Unreadable notes have been preserved.')}
          </p>
        )}
        <div
          className="controls format"
          onMouseDown={(e) => {
            if (e.target.closest('button')) e.preventDefault()
          }}
        >
          {[
            [Bold, 'bold', t('粗体', 'Bold')],
            [Italic, 'italic', t('斜体', 'Italic')],
            [Underline, 'underline', t('下划线', 'Underline')],
            [Highlighter, 'hiliteColor', t('强调', 'Highlight'), '#fce099'],
            [Quote, 'formatBlock', t('引用块', 'Blockquote'), 'blockquote'],
          ].map(([icon, k, label, v]) => (
            <Btn key={k} icon={icon} label={label} onClick={() => cmd(k, v)} />
          ))}
          <input
            aria-label={t('字色', 'Text color')}
            type="color"
            defaultValue="#a0522d"
            onChange={(e) => cmd('foreColor', e.target.value)}
          />
          <Picker
            label={t('字号', 'Size')}
            value="3"
            onChange={(v) => cmd('fontSize', v)}
            options={{ 2: 'S', 3: 'M', 4: 'L', 5: 'XL' }}
          />
          <Btn icon={Image} label={t('插入图片', 'Add image')} onClick={() => file.current.click()} />
          <input
            type="file"
            ref={file}
            hidden
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              if (e.target.files[0]) insertImage(e.target.files[0])
              e.target.value = ''
            }}
          />
        </div>
        {panel === 'note' && !library && (
          <AgentDraft
            key={id + '/' + key}
            paper={id}
            destination={foreign ? ownerName + ' · ' + name : name}
            insert={insert}
            go={go}
            isCurrent={() => keyFor(active.current) === key}
          />
        )}
        <section className="sheet scroll" ref={sheet}>
          <input
            className="noteTitle"
            aria-label={t('便笺标题', 'Note title')}
            value={text(note.title)}
            onChange={(e) => update({ title: e.target.value })}
            placeholder={t('阅读便笺', 'Reading notes')}
          />
          <div
            className="editor"
            role="textbox"
            aria-label={t('便笺正文', 'Note body')}
            aria-multiline="true"
            data-placeholder={t(
              '写下你的判断，或从原文拖入一段引文…',
              'Write your thoughts or drag in a passage…',
            )}
            ref={editor}
            contentEditable
            suppressContentEditableWarning
            onInput={input}
            onClick={(e) => {
              let a = e.target.closest('a')
              if (a) {
                e.preventDefault()
                if (!a.href) return
                const ref = new URL(a.href)
                const owner = ref.pathname.slice(1)
                if (
                  ref.protocol !== 'paperviz:' ||
                  ref.hostname !== 'open' ||
                  !/^[a-f0-9]{64}$/.test(owner)
                )
                  return
                const n = Number(ref.searchParams.get('page')),
                  phrase = ref.searchParams.get('text')
                if (!Number.isSafeInteger(n) || n < 1) return
                const block = /^\d+$/.test(a.dataset.block) ? Number(a.dataset.block) : -1
                if (owner === id) go(n, +a.dataset.y || 0, true, phrase, block)
                else
                  followNoteSource(
                    owner,
                    { page: n, text: phrase, block },
                    note,
                    () => keyFor(active.current) === key && a.isConnected && !a.closest('[hidden]'),
                  ).catch(toast)
              }
            }}
            onPaste={(e) => {
              e.preventDefault()
              const f = e.clipboardData.files[0]
              if (f?.type.startsWith('image/')) insertImage(f)
              else cmd('insertText', e.clipboardData.getData('text/plain'))
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.stopPropagation()
              e.preventDefault()
              const s = e.dataTransfer.getData('application/x-pv')
              if (s) {
                try {
                  const source = JSON.parse(s)
                  if (typeof source?.text === 'string' && Number.isInteger(source.page)) insert(source)
                } catch {
                  toast(t('引文无效', 'Invalid quotation'))
                }
              } else if (e.dataTransfer.files[0]?.type.startsWith('image/'))
                insertImage(e.dataTransfer.files[0])
              else cmd('insertText', e.dataTransfer.getData('text/plain'))
            }}
          />
        </section>
        {additions && config.mirror && additions.paper === note.owner && additions.vault === config.vault && (
          <VaultAdditions target={additions} close={() => showAdditions(null)} />
        )}
        {rev && (
          <Revisions
            entries={revisions}
            note={note}
            close={() => H(false)}
            sanitize={clean}
            restore={async ({ item, stamp, html }) => {
              if (active.current.stamp !== stamp || keyFor(active.current) !== key) return
              const pending = book.put(note, { html, title: text(item.title) }, { snapshot: true })
              const submitted = active.current.stamp
              if ((await pending) && keyFor(active.current) === key && submitted === active.current.stamp) {
                if (editor.current) editor.current.innerHTML = html
                H(false)
                E(false)
              }
            }}
          />
        )}
        {preview && preview.stamp === note.stamp && (
          <Modal title={preview.note} close={() => V(null)}>
            <p>{t('预览管理段。其余文字保留。', 'Preview the managed block. Other text is preserved.')}</p>
            <div className="preview">
              <h3>{ownerName}</h3>
              <div dangerouslySetInnerHTML={{ __html: clean(note.html) }} />
            </div>
            <details>
              <summary>{t('查看 Markdown 变更', 'View Markdown changes')}</summary>
              <pre>{preview.patch}</pre>
            </details>
            <footer>
              <Btn
                onClick={() => {
                  V(null)
                  settings('vault')
                }}
              >
                {t('更改目标', 'Change target')}
              </Btn>
              <Btn
                className="primary"
                disabled={!preview.changed}
                onClick={async () => {
                  let r = await call('connect.write', { ticket: preview.ticket })
                  V(null)
                  if (keyFor(active.current) === key) Written(r.note)
                  toast(t('已写入 ', 'Saved to ') + r.note)
                }}
              >
                {preview.changed ? t('写入 Obsidian', 'Write to Obsidian') : t('已是最新', 'Up to date')}
              </Btn>
            </footer>
          </Modal>
        )}
      </div>
    </div>
  )
}
