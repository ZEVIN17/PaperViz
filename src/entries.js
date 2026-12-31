// Data-only functions, shared by the two history views. A paper id always
// participates in identity because legacy records often have integer-like ids.
export const keyFor = (r) => r.owner + '/' + r.id
export const isActive = (r) => !r.deletedAt && !r.archived
import { text } from '../desktop/entry-text.cjs'
import { availableChoice, sameChoice } from './model-preferences.js'
export {
  text,
  cleanText,
  entryText,
  snippet,
  resumeKind,
  latestPreview,
  chatLocation,
} from '../desktop/entry-text.cjs'
// Carry explicit navigation through to the panel. Remember it only when
// the panel has actually found the record in the destination paper.
export function readerTarget(doc, { kind, id, owner, page, priorOnly }) {
  const metadata = {
    ...doc.metadata,
    panel: kind,
    [kind]: id,
    ...(kind === 'note' && { noteOwner: owner }),
  }
  return [
    { ...doc, metadata, revisit: kind },
    !priorOnly && page && page !== metadata.page ? { page } : undefined,
  ]
}
let wordBreaks
export function sessionTitle(question) {
  const base = text(question).trim().replace(/\s+/g, ' ')
  const subject = base
    .replace(
      /^(?:(?:请|麻烦|可以|能否|帮我|你能|给我|能不能|帮忙|简单|详细|一下|结合原文|根据这篇论文)+[，, ]*|(?:please |could you |can you |would you )+)/i,
      '',
    )
    .replace(/^(?:解释一下|分析一下|讲解一下|告诉我|给出|解释|概括|总结|explain |summari[sz]e )/i, '')
    .trim()
    .replace(/[。？?！!]+$/, '')
  const title = subject || base
  const chinese = /[\u3400-\u9fff]/.test(title)
  const max = chinese ? 24 : 56
  const chars = Array.from(title)
  if (chars.length <= max) return title
  // Long prompts often differ only in their final condition. Keep it and
  // avoid cutting through the words of a figure or table identifier.
  const anchor = title.match(
    /(?:\b(?:fig(?:ure)?|table|eq(?:uation)?|appendix)\.?\s*|图\s*|表\s*|式\s*)\(?[A-Z]?\d+(?:[a-z]|\([a-z]\))?\)?/iu,
  )?.[0]
  const last = title.split(/[,，。；;]\s*/).at(-1)
  if (last !== title && Array.from(last).length <= max) {
    if (/^(?:为什么|如何|是否|怎么|能否|为何|why |how |what |which |compare )/i.test(last)) return last
    const focus = last.match(/^(?:特别是|尤其是|重点是|重点关注)(.+)$/u)
    if (focus) {
      const before = title.slice(0, -last.length).replace(/[,，\s]+$/, '')
      const action = before.split(/如何|怎么|是否|请问/).at(-1)
      if (action && Array.from(action + ' · ' + focus[1]).length <= max) return action + ' · ' + focus[1]
    }
  }
  if (anchor && chinese) {
    const precise = title.slice(title.indexOf(anchor))
    if (precise.length <= max && precise.length >= 12 && /^(图|表|式)/.test(anchor)) return precise
  }
  const join = (limit) => {
    const left = Math.ceil(limit * 0.52)
    const right = chars.length - (limit - left)
    let head = chars.slice(0, left).join('')
    let tail = chars.slice(right).join('')
    if (chinese) {
      wordBreaks ??= new Intl.Segmenter('zh', { granularity: 'word' })
      const words = wordBreaks.segment(title)
      const end = words.containing(head.length)
      const start = words.containing(title.length - tail.length)
      if (end.index > 0) head = title.slice(0, end.index)
      if (start.index < title.length - tail.length && start.index + start.segment.length < title.length)
        tail = title.slice(start.index + start.segment.length)
    }
    if (/\w/.test(chars[left]) && /\w/.test(chars[left - 1])) head = head.replace(/\s+\S+$/, '')
    if (/\w/.test(chars[right]) && /\w/.test(chars[right - 1])) tail = tail.replace(/^\S+\s+/, '')
    return head.replace(/[\s，,;；]+$/, '') + '…' + tail.replace(/^[\s，,;；]+/, '')
  }
  const short = join(max)
  if (anchor && !short.includes(anchor) && anchor.length < max / 2)
    return anchor + ' · ' + join(max - anchor.length - 3)
  return short
}
export function branchChat(previous, index, id, prefix) {
  if (previous.messages[index]?.role !== 'assistant' || previous.messages[index]?.partial)
    throw Error('Incomplete response')
  const messages = previous.messages.slice(0, index + 1)
  const questions = messages.filter((m) => m.role === 'user')
  const subject = sessionTitle(questions.at(-1)?.content) || text(previous.title)
  return {
    owner: previous.owner,
    id,
    topic: previous.topic,
    title: prefix + (questions.length ? questions.length + ' · ' : '') + subject,
    messages,
    branch: { parent: previous.id, through: index },
    scope: 'page',
    preference: previous.preference,
    route: previous.route,
    historyStart: Math.min(messages.length, previous.historyStart || 0),
  }
}
export function routeFor(config, pref) {
  if (!pref) return config
  const live = config.routes?.[pref.provider]
  const row = live?.catalog?.items?.find((m) => m.id === pref.model)
  const saved = live && (sameChoice(live, pref) || live.presets?.some((item) => sameChoice(item, pref)))
  const authorized = live?.binding === pref.binding && availableChoice(live, pref, row, saved)
  return {
    ...live,
    provider: text(pref.provider),
    model: text(pref.model),
    effort: text(pref.effort),
    modelLabel: row?.name || text(pref.model) || live?.modelLabel,
    capabilities: {
      ...live?.capabilities,
      vision:
        row?.vision ??
        (live?.model === pref.model ? live?.capabilities?.vision : live?.catalog?.vision) ??
        null,
      effort: row?.effort || [],
    },
    ready: !!authorized,
    changed: !authorized,
  }
}
export const preferenceOf = (r) =>
  r?.ready && r.binding
    ? { provider: r.provider, model: r.model || '', effort: r.effort || '', binding: r.binding }
    : undefined

// Only a failed local save creates an emergency copy. Keep it separate from the
// library and from any provider thread until the reader chooses to save it.
// A full or unavailable browser store must not erase the in-memory copy.
export async function recoveryScope(root) {
  const bytes = new TextEncoder().encode(root)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}
const failedPrefix = (scope) => 'paperviz:unsaved:1:' + scope + ':'
const inMemory = new Map()
export function guardUnsaved(event) {
  if (!inMemory.size) return
  event.preventDefault()
  event.returnValue = false
}
function failedKey(root, kind, row) {
  return failedPrefix(root) + JSON.stringify([kind, row.owner, row.id])
}
function failedKeys(root) {
  const keys = new Set(inMemory.keys())
  try {
    for (let i = 0; i < localStorage.length; i++) keys.add(localStorage.key(i))
  } catch {}
  const prefix = failedPrefix(root)
  return [...keys].filter((k) => k?.startsWith(prefix))
}
function recoveryRows(root, kind, paper) {
  const list = []
  for (const key of failedKeys(root)) {
    try {
      const [type, owner, id] = JSON.parse(key.slice(failedPrefix(root).length))
      if (type !== kind || !/^[a-f0-9]{64}$/.test(owner)) continue
      const item = inMemory.get(key) ?? JSON.parse(localStorage.getItem(key))
      if (paper !== null && item?.origin !== paper && owner !== paper) continue
      const { row } = item
      if (
        owner !== row.owner ||
        id !== row.id ||
        typeof id !== 'string' ||
        !id ||
        (kind === 'note' ? typeof row.html !== 'string' : !Array.isArray(row.messages))
      )
        continue
      list.push({ ...item, volatile: inMemory.has(key) })
    } catch {}
  }
  return list
}
export function failedEntries(root, kind, paper) {
  return !paper ? [] : recoveryRows(root, kind, paper)
}
export function allFailed(root) {
  return ['note', 'chat'].flatMap((kind) => recoveryRows(root, kind, null).map((r) => ({ ...r, kind })))
}
const recoveryChanges = new Set()
export function watchFailures(callback) {
  recoveryChanges.add(callback)
  return () => recoveryChanges.delete(callback)
}
function notify(root) {
  for (const fn of recoveryChanges) fn(root)
}
export function retainFailed(root, kind, origin, row) {
  const key = failedKey(root, kind, row)
  const item = { origin, row }
  try {
    localStorage.setItem(key, JSON.stringify(item))
    inMemory.delete(key)
    return item
  } catch {
    inMemory.set(key, item)
    return { ...item, volatile: true }
  } finally {
    notify(root)
  }
}
export function forgetFailed(root, kind, row) {
  const key = failedKey(root, kind, row)
  inMemory.delete(key)
  try {
    localStorage.removeItem(key)
  } catch {}
  notify(root)
}
// Bind review to specific recovery values, not just a count. The snapshot
// stays inside this renderer. No emergency draft travels with the delete IPC.
export async function pendingRemoval(library, ids) {
  const root = await recoveryScope(library)
  const removed = new Set(ids)
  function current() {
    const result = new Map()
    for (const key of failedKeys(root)) {
      let owner
      try {
        owner = JSON.parse(key.slice(failedPrefix(root).length))[1]
      } catch {
        continue
      }
      if (!removed.has(owner)) continue
      const memory = inMemory.get(key)
      const value = memory ? JSON.stringify(memory) : localStorage.getItem(key)
      if (value != null) result.set(key, value)
    }
    return result
  }
  const expected = current()
  return {
    count: expected.size,
    matches() {
      const now = current()
      return expected.size === now.size && [...expected].every(([key, value]) => now.get(key) === value)
    },
    clear() {
      // A late failure can arrive during the database transaction. Discard
      // only unchanged copies covered by explicit confirmation.
      let kept = false
      for (const [key, value] of current()) {
        if (expected.get(key) !== value) {
          kept = true
          continue
        }
        try {
          localStorage.removeItem(key)
          inMemory.delete(key)
        } catch {
          kept = true
        }
      }
      if (expected.size) notify(root)
      return !kept
    },
  }
}
export async function clearFailedEntries(library, ids) {
  return (await pendingRemoval(library, ids)).clear()
}
