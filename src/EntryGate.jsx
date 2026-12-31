import React, { useState, useEffect, useRef } from 'react'
import { useApp, call, uid, Btn } from './ui'
import { useReading } from './reading-context'
import { isActive, keyFor, recoveryScope, failedEntries, retainFailed, forgetFailed } from './entries'

const RecoveryScope = React.createContext(null)

// Do not pull every revision, note image and conversation through IPC before
// showing the first PDF page. Only pay for a history when it is first opened.
export function EntryGate({ kind, children: Panel }) {
  const { paper, panel } = useReading(),
    { t, lib } = useApp()
  const [rows, set] = useState(null),
    [error, fail] = useState(''),
    [retry, again] = useState(0)
  useEffect(() => {
    let live = true
    async function read() {
      const metadata = paper.metadata
      const preferred =
        kind === 'note' && metadata.noteOwner && metadata.noteOwner !== paper.id
          ? undefined
          : metadata[kind]
      const [{ entries, partial }, scope] = await Promise.all([
        call('entryStart', { paper: paper.id, kind, preferred }),
        recoveryScope(lib.root),
      ])
      if (kind === 'note' && metadata.noteOwner && metadata.noteOwner !== paper.id) {
        const owner = await call('open', { id: metadata.noteOwner })
        if (owner && !owner.deleted && metadata.note) {
          const extra = await call('entries', { paper: owner.id, kind, id: metadata.note })
          if (
            extra &&
            isActive(extra) &&
            Array.isArray(extra.linkedPapers) &&
            extra.linkedPapers.includes(paper.id)
          )
            entries.push({ ...extra, ownerTitle: owner.title })
        }
      }
      if (live) set({ entries, scope, partial })
    }
    read().catch((e) => {
      if (live) fail(e.message)
    })
    return () => {
      live = false
    }
  }, [retry])
  if (!rows)
    return (
      <div className="pane" hidden={panel !== kind}>
        {error && (
          <div role="alert" className="warn">
            {error}
            <Btn
              onClick={() => {
                fail('')
                again((i) => i + 1)
              }}
            >
              {t('重试', 'Retry')}
            </Btn>
          </div>
        )}
      </div>
    )
  return (
    <RecoveryScope.Provider value={rows.scope}>
      <Panel initial={rows.entries} partial={rows.partial} />
    </RecoveryScope.Provider>
  )
}

// The ref provides immediate identity for asynchronous captures and streamed
// responses. Optimistic state updates must never rely on a stale React closure.
export function useEntries(kind, initial, partial = false) {
  const { paper, patch } = useReading(),
    { t, toast } = useApp()
  const scope = React.useContext(RecoveryScope)
  const [failed, setFailed] = useState(() => failedEntries(scope, kind, paper.id))
  const drafts = useRef(failed)
  function rememberDraft(row) {
    const item = retainFailed(scope, kind, paper.id, row)
    drafts.current = [item, ...drafts.current.filter((d) => keyFor(d.row) !== keyFor(row))]
    setFailed(drafts.current)
  }
  function clearDraft(row) {
    if (!drafts.current.some((d) => keyFor(d.row) === keyFor(row))) return
    forgetFailed(scope, kind, row)
    drafts.current = drafts.current.filter((d) => keyFor(d.row) !== keyFor(row))
    setFailed(drafts.current)
  }
  function blank() {
    return { owner: paper.id, id: uid(), title: '', ...(kind === 'note' ? { html: '' } : { messages: [] }) }
  }
  const [{ first, missing }] = useState(() => {
    const owner = kind === 'note' ? paper.metadata.noteOwner || paper.id : paper.id
    const available = initial.filter(isActive)
    const id = paper.metadata[kind]
    const exact = available.find((r) => r.owner === owner && r.id === id)
    if (exact) return { first: exact }
    if (kind === 'chat' && id) {
      // A new recovery fragment has a fresh, unpersisted id. Only bind
      // an explicit choice to its one known source. Never guess another chat.
      const copies = available.filter(
        (r) => r.owner === owner && !r.stamp && r.recovered && r.recoveredFrom === id,
      )
      if (copies.length === 1) return { first: copies[0] }
    }
    if (paper.revisit === kind) return { first: blank(), missing: true }
    return { first: available.find((r) => r.owner === paper.id) || blank() }
  })
  const [rows, set] = useState(initial),
    [current, select] = useState(first)
  const [status, mark] = useState(''),
    [library, browse] = useState(!!missing),
    [reselection, refreshSelection] = useState(0)
  const active = useRef(first),
    all = useRef(initial)
  const onRecover = useRef(null)
  const writes = useRef(new Map())
  const remembered = useRef(null)
  function find(row) {
    return keyFor(row) === keyFor(active.current)
      ? active.current
      : all.current.find((r) => keyFor(r) === keyFor(row)) || row
  }
  function remember(row) {
    const key = keyFor(row)
    if (remembered.current === key) return
    remembered.current = key
    patch({ [kind]: row.id, ...(kind === 'note' ? { noteOwner: row.owner } : {}) }).catch((e) => {
      if (remembered.current === key) remembered.current = null
      toast(e)
    })
  }
  useEffect(() => {
    if (missing)
      toast(
        t(
          '所选记录不可用，请在历史中重新选择。',
          'That entry is unavailable. Select another from history.',
        ),
      )
    if (paper.revisit === kind && first.id === paper.metadata[kind] && first.stamp) remember(first)
  }, [])
  function choose(row, { smooth = true, keepPanel = false } = {}) {
    if (row.owner === paper.id && row.stamp && !all.current.some((r) => keyFor(r) === keyFor(row)))
      replaceRows([...all.current, row])
    // Explicitly reopening the same remote id can supply a newer body. Never
    // leave the old editor DOM paired with the new optimistic write stamp.
    if (kind === 'note' && keyFor(row) === keyFor(active.current) && row.html !== active.current.html)
      refreshSelection((n) => n + 1)
    active.current = row
    select(row)
    if (!keepPanel) browse(false)
    mark(drafts.current.some((d) => keyFor(d.row) === keyFor(row)) ? '!' : '')
    if (row.owner !== paper.id && !(Array.isArray(row.linkedPapers) && row.linkedPapers.includes(paper.id)))
      return
    if (row.stamp || row.recovered || !smooth) remember(row)
  }
  function stage(row) {
    active.current = row
    select(row)
  }
  function replaceRows(next) {
    all.current = next
    set(next)
  }
  // Only hydrate an absent original. A late read must never replace another edit.
  async function refreshOriginal(row) {
    try {
      const latest = await call('entries', { kind, paper: row.owner, id: row.id })
      if (!latest || all.current.some((r) => keyFor(r) === keyFor(row))) return
      replaceRows([...all.current, { ...latest, ownerTitle: row.ownerTitle }])
    } catch (e) {
      toast(e)
    }
  }
  // Switch the editor to the actual copy, including any typing that was queued
  // before the first save came back. Never change the user's newly chosen row.
  function recover(next, id, failed, opts) {
    const key = keyFor(next)
    const copy = {
      ...next,
      id,
      conflictOf: next.id === id ? next.conflictOf : next.id,
      deletedAt: null,
      archived: false,
      threadId: undefined,
    }
    if (failed && opts.failureDraft != null) {
      copy.draft = opts.failureDraft
      copy.draftPage = opts.failurePage ?? null
    }
    if (failed) rememberDraft(copy)
    onRecover.current?.(next, copy)
    if (keyFor(active.current) === key) {
      stage(copy)
      mark(failed ? '!' : '✓')
      if (!failed) remember(copy)
    }
    replaceRows([copy, ...all.current.filter((r) => keyFor(r) !== key && keyFor(r) !== keyFor(copy))])
    if (next.id !== id) refreshOriginal(next)
  }
  function put(row, part = {}, opts = {}) {
    const old = opts.retry || (opts.organize && row.owner !== paper.id) ? row : find(row)
    const key = keyFor(old)
    const now = Date.now()
    const next = {
      ...old,
      ...part,
      owner: old.owner,
      id: old.id,
      stamp: uid(),
      ...(!old.stamp && !old.createdAt ? { createdAt: now } : {}),
      updatedAt: opts.keepDate && old.updatedAt ? old.updatedAt : now,
    }
    const focused = key === keyFor(active.current)
    const draft = drafts.current.find((d) => keyFor(d.row) === key)
    const inFlight = writes.current.get(key)
    const recovery = inFlight?.recovery ?? uid()
    const edit = {
      recovery,
      expected: draft && !inFlight ? null : (old.stamp ?? null),
      snapshot: opts.snapshot,
    }
    const { ownerTitle, ...value } = next
    const write = () => call('save', { kind, paper: next.owner, id: next.id, value, edit })
    if (opts.adopt) {
      // The proposal already has its own durable copy. Do not mutate the
      // editor or create a recovery copy until the atomic operation succeeds.
      if (!focused || kind !== 'note' || draft || inFlight)
        throw Error(t('请等便笺保存后再采纳。', 'Wait for the note to save before accepting.'))
      edit.adopt = opts.adopt
      edit.snapshot = true
      return write().then(() => {
        const latest = all.current.find((r) => keyFor(r) === key)
        if (latest && latest.stamp !== old.stamp) return true
        replaceRows([next, ...all.current.filter((r) => keyFor(r) !== key)])
        if (keyFor(active.current) === key && active.current.stamp === old.stamp) {
          stage(next)
          mark('✓')
          remember(next)
          opts.reveal?.()
        }
        return true
      })
    }
    const compact =
      kind === 'chat' &&
      typeof old.stamp === 'string' &&
      !draft &&
      !inFlight &&
      !opts.retry &&
      !opts.organize &&
      old.preference === next.preference &&
      ('draft' in part || 'scrollTop' in part) &&
      Object.keys(part).every(
        (k) => k === 'draft' || k === 'draftPage' || k === 'scrollTop' || k === 'preference',
      )
    const pending = compact
      ? call('composer', {
          paper: next.owner,
          id: next.id,
          edit,
          value: {
            ...('draft' in part ? { draft: next.draft } : {}),
            ...('draftPage' in part ? { draftPage: next.draftPage } : {}),
            ...('scrollTop' in part ? { scrollTop: next.scrollTop } : {}),
            updatedAt: next.updatedAt,
            stamp: next.stamp,
          },
        }).then((result) => {
          if (!result.full) return result
          // A newer pending full edit already contains this draft as well.
          if (writes.current.get(key)?.stamp !== next.stamp) return { conflict: true }
          return write()
        })
      : write()
    writes.current.set(key, { recovery, stamp: next.stamp })
    replaceRows([next, ...all.current.filter((i) => keyFor(i) !== key)])
    if (focused) {
      if (kind === 'note' && opts.organize && old.html !== active.current.html)
        refreshSelection((n) => n + 1)
      if (!old.stamp && !draft) remember(next)
      stage(next)
      mark('…')
    }
    // An earlier acknowledgement belongs to an earlier snapshot. The final
    // one also covers rapid edits routed to the same recovery id by SQLite.
    function latest() {
      if (writes.current.get(key)?.stamp !== next.stamp) return false
      writes.current.delete(key)
      return true
    }
    return pending.then(
      (result) => {
        if (!latest()) return !result.conflict
        clearDraft(next)
        if (result.conflict) {
          recover(next, result.id, false, opts)
          toast(
            t(
              '其他修改已保留。你的版本已另存为恢复副本。',
              'Another edit was preserved. Your version is a recovery copy.',
            ),
          )
          return false
        }
        if (next.stamp === active.current.stamp) {
          if (
            draft ||
            (next.owner !== paper.id &&
              Array.isArray(next.linkedPapers) &&
              next.linkedPapers.includes(paper.id))
          )
            remember(next)
          else if (
            next.owner !== paper.id &&
            Array.isArray(old.linkedPapers) &&
            old.linkedPapers.includes(paper.id)
          ) {
            const here = all.current.find((r) => r.owner === paper.id && isActive(r))
            remembered.current = null
            patch({ noteOwner: paper.id, note: here?.id ?? null }).catch(toast)
          }
          mark('✓')
        }
        return true
      },
      (e) => {
        if (!latest()) return false
        const metadataOnly =
          !inFlight &&
          !draft &&
          (opts.keepDate || opts.organize || 'linkedPapers' in part) &&
          !['html', 'title', 'topic', 'draft', 'messages'].some((k) => k in part)
        if (metadataOnly) {
          // A failed delete, restore or scroll cannot create a visible copy
          // of a trashed record. Keep the last acknowledged state.
          if (keyFor(active.current) === key) {
            stage(old)
            mark('')
          }
          replaceRows(all.current.map((r) => (keyFor(r) === key ? old : r)))
        } else recover(next, draft ? next.id : recovery, true, opts)
        toast(e)
        return false
      },
    )
  }
  async function retry(item) {
    try {
      const latest = drafts.current.find((d) => keyFor(d.row) === keyFor(item.row))
      if (!latest || writes.current.has(keyFor(item.row))) return
      const owner = await call('open', { id: item.row.owner })
      if (!owner || owner.deleted) throw Error(t('请先恢复来源论文。', 'Restore the source paper first.'))
      if (!drafts.current.includes(latest) || writes.current.has(keyFor(item.row))) return
      const before = active.current
      const ok = await put({ ...latest.row, ownerTitle: owner.title }, {}, { retry: true })
      if (ok && active.current === before) choose(find(latest.row))
      return ok
    } catch (e) {
      toast(e)
    }
  }
  function create(row = blank()) {
    choose(row)
    return put(row)
  }
  function organize(row, part) {
    const pending = put(row, part, { organize: true })
    if (keyFor(row) === keyFor(active.current) && !isActive({ ...row, ...part })) {
      const next = all.current.find((r) => r.owner === paper.id && isActive(r)) || blank()
      const reopen = library
      choose(next)
      if (reopen) browse(true)
      if (partial && !next.stamp) {
        // The last materialized item may not be the last on this paper.
        // Never take focus back from a new thought started during this read.
        pending
          .then(async (ok) => {
            if (!ok || active.current !== next) return
            const result = await call('entryStart', { paper: paper.id, kind })
            if (active.current !== next) return
            const available = result.entries.filter(isActive)
            const fallback =
              kind === 'note'
                ? available.find((r) => typeof r.html === 'string')
                : available.find(
                    (r) =>
                      Array.isArray(r.messages) &&
                      r.messages.every(
                        (m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string',
                      ),
                  )
            if (fallback) choose(fallback, { keepPanel: true })
          })
          .catch(toast)
      }
    }
    return pending
  }
  return {
    current,
    rows,
    partial,
    active,
    all,
    onRecover,
    find,
    create,
    put,
    stage,
    choose,
    organize,
    library,
    browse,
    status,
    reselection,
    failed,
    retry,
    blank,
  }
}
