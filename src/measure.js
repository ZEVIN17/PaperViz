// Never infer a unit or a data type from a caption. Only accept complete,
// selectable decimal tokens, not dates, scientific notation or compound scores.
import { linesIn } from './vision-index.js'
export function decimal(text) {
  const m = /^([+−-]?)(\d{1,15})(?:\.(\d{1,12}))?(%)?$/.exec(text.trim())
  if (!m) return null
  const [, sign, int, frac = '', unit = ''] = m
  return { num: BigInt(int + frac) * (sign && sign !== '+' ? -1n : 1n), places: frac.length, unit }
}
export function subtract(a, b) {
  const x = decimal(a),
    y = decimal(b)
  if (!x || !y || x.unit !== y.unit) return null
  const places = Math.max(x.places, y.places)
  const diff = x.num * 10n ** BigInt(places - x.places) - y.num * 10n ** BigInt(places - y.places)
  let str = (diff < 0n ? -diff : diff).toString().padStart(places + 1, '0')
  if (places) str = str.slice(0, -places) + '.' + str.slice(-places)
  return { text: (diff < 0n ? '−' : '') + str, points: x.unit === '%' }
}
export function measurements(item) {
  if (item?.kind !== 'table' || !item.area || !item.lines) return []
  const candidates = linesIn(item.area, item.lines).filter(
    (l) => decimal(l.text) && l.w > 0 && l.w < 0.16 && l.bottom > l.y,
  )
  return candidates
    .filter((c) =>
      candidates.some((d) => d !== c && Math.abs(d.y - c.y) > 0.005 && Math.abs(d.x - c.x) < 0.015),
    )
    .sort((a, b) => (Math.abs(a.y - b.y) < 0.003 ? a.x - b.x : a.y - b.y))
    .slice(0, 180)
}
