// Offline comparisons and layout primitives. Neither can change the model's wording.
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
// Input and translation may use .72 and 0.72 interchangeably. Supply the
// zero only for comparison. Fig.2, Sec.3.2, versions and 1,000.5 keep
// their punctuation. Never change the returned translation or layout offsets.
export const leadingZero = (s) => s.replace(/(?<![A-Za-z\d.])\.(?=\d)/gu, '0.')
const normalize = (s) => leadingZero(s).replaceAll('µ', 'μ').replaceAll('℃', '°C').replaceAll('℉', '°F')
const tight = (s) => s.replace(/\s+/gu, '')
const matches = (text, pattern) => (text.match(pattern) || []).map(tight)

// High-confidence abbreviated measurements only. Spelled-out unit names
// are meant to be translated. Case matters (mW is different from MW).
// Start at the full number only. A comma or decimal point inside an
// existing numeric token must not start another scan of its entire suffix.
const startNumber = String.raw`(?<!\d)(?<!\d[.,])`
const mantissa = String.raw`(?:\d+(?:[.,]\d+)*|(?<![a-zA-Z.])\.\d+)`
const amount = mantissa + String.raw`(?:[eE][+−-]?\d+)?`
const base = String.raw`(?:Wh|Hz|Pa|Wb|mol|rad|sr|cd|lm|lx|eV|Ohm|Ω|[mgsALVWNJCTFKH])`
const unit = String.raw`(?:(?:da|[YZEPTGMkhdcmunpfazyμ])?${base}|[KMGTPE]i?B|dB|mmHg|min|h|°[CF]|°|ppm|ppb|fps|dpi|px|[‰%])`
// Explicit aliases, no scaling. Only read full unit words immediately
// after a quantity. Keep prefixes (especially m and M) case sensitive.
const alias = new RegExp(
  startNumber +
    String.raw`(?<![a-zA-Z.])(` +
    amount +
    String.raw`)\s*((?:[Mm]inutes?|[Hh]ours?|hrs?|[Vv]olts?)(?![A-Za-z])|分钟|分鐘|小时|小時|伏特|千?瓦(?:小?[时時]))`,
  'gu',
)
function measurements(text) {
  return text.replace(alias, (_, number, word) => {
    if (/^(?:[Mm]|分)/.test(word)) return number + ' min'
    if (/^(?:[Hh]|小)/.test(word)) return number + ' h'
    if (/^(?:[Vv]|伏)/.test(word)) return number + ' V'
    return number + (word.startsWith('千') ? ' kWh' : ' Wh')
  })
}
const power = String.raw`(?:\^[−+-]?\d+|[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)?`
const measurement = new RegExp(
  // A leading article in "2 A …" is ambiguous with amperes, as is
  // the article after an alphanumeric row label. Do not infer a unit.
  startNumber +
    String.raw`(?<![a-zA-Z.])(?!^\d+(?:\.\d+)*\s+A\s+[a-z])(?!\d+\s+A\.D\.)` +
    amount +
    String.raw`\s*` +
    unit +
    power +
    String.raw`(?:\s*[/·]\s*` +
    unit +
    power +
    String.raw`)*(?![a-zA-Z])`,
  'gu',
)
const exponent = new RegExp(startNumber + mantissa + String.raw`[Ee][+−-]?\d+`, 'gu')
const separatedSign = /[+−-]\s+\d+(?:[.,]\d+)*/gu

// Only unambiguous roles are compared. Figure suffixes may be parenthesized.
const pointer =
  /(?:\b(fig(?:ure)?s?|tables?|eq(?:uation)?s?)\.?\s*|([图圖]|表格?|公式|方程(?:式)?|式))\s*[（(]?([sSaA]?\d+(?:\.\d+)*)(?:([a-z])(?![a-z])|\s*[(（]([a-z])(?:[)）]|(?=\s*[-–—,，、至])))?/giu
const romanTable = /(?:\b(?:Tables?|TABLES?|tables?)\s+|表格?\s*)([IVXLCDM]{1,12})(?![a-zA-Z\d])/gu
// Only continue an explicit subfigure label, never a bare number. Stop
// before prose such as “Fig. 2a, a finding that …” and keep list order.
const continuation =
  /\s*([-–—至]|(?:,\s*)?(?:and\b|和|及|与)|[,，、&])\s*([（(]?)([a-z])(?![a-z\d])[)）]?/iuy
function panelList(text, m) {
  let result = m[4] || m[5] || ''
  if (!result) return result
  continuation.lastIndex = m.index + m[0].length
  for (let i = 1; i < 26; i++) {
    const part = continuation.exec(text)
    if (!part) break
    if (!part[2] && part[3] === 'a' && /^\s+[a-z]{2}/i.test(text.slice(continuation.lastIndex))) break
    result += (/^[-–—至]$/.test(part[1]) ? '-' : ',') + part[3]
  }
  return result
}
const bracketed = /[\[［【]\s*\d+(?:\s*[-–,，、]\s*\d+)*\s*[\]］】]/gu
function quantities(input) {
  const text = measurements(input)
  const list = [],
    suffixEnds = new Set()
  for (const m of text.matchAll(pointer)) {
    const role = m[1] || m[2]
    // The A in Fig. 2A is a subfigure, not amperes. Keep the role and
    // exact suffix check when a translation uses 图 2(A).
    if (m[4]) suffixEnds.add(m.index + m[0].length)
    list.push(
      (/^[f图圖]/i.test(role) ? 'figure' : /^[t表]/i.test(role) ? 'table' : 'equation') +
        m[3] +
        panelList(text, m),
    )
  }
  for (const s of matches(text, bracketed))
    list.push(
      'citation' +
        s
          .slice(1, -1)
          .replace(/[，、]/g, ',')
          .replaceAll('–', '-'),
    )
  const measures = []
  for (const m of text.matchAll(measurement))
    if (!suffixEnds.has(m.index + m[0].length)) measures.push(tight(m[0]))
  return { references: list, measures }
}

// Walk delimiters once even for malformed input with many opening marks.
function delimited(text) {
  const spans = []
  let start = 0,
    close
  for (const { 0: mark, index } of text.matchAll(/\\[()[\]]|\$\$?/gu)) {
    if (close) {
      if (mark === close) {
        spans.push(text.slice(start, index + mark.length))
        close = null
      }
    } else if (
      mark === '\\(' ||
      mark === '\\[' ||
      mark === '$$' ||
      (mark === '$' && !/^(?:\s|\d+\s)/.test(text.slice(index + 1)))
    ) {
      start = index
      close = mark === '\\(' ? '\\)' : mark === '\\[' ? '\\]' : mark
    }
  }
  return spans
}
const symbols = /[\p{Script=Greek}⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹₊₋₀₁₂₃₄₅₆₇₈₉=≈≃≠≡±∓∑∫∏√∞≤≥<>×÷∝∈∉∂∇→⇒↔]/gu
// Common two-letter products (ma, mx, mc) and differentials (dx, dt).
// Avoid treating short prose such as "if x = 3" as a standalone equation.
const pair = String.raw`(?!(?:of|in|is|if|to|or|at|on|by|as|we|it|an|be|so|do|no|go|us)(?![A-Za-z]))[a-z][A-Za-z]`
const product = new RegExp('^' + pair + '$', 'u')
const variable = String.raw`(?<![A-Za-z])(?:[A-Za-z]|[A-Z]{2,6}|${pair}|\p{Script=Greek})(?![A-Za-z])(?:_[\w]+|[⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]+)?`
const term = '(?:' + variable + '|' + startNumber + amount + ')'
const expression = new RegExp(term + String.raw`(?:\s*[=<>≠≈≤≥±∓+*/^×÷−-]\s*` + term + ')+', 'gu')
function expressions(text) {
  return (text.match(expression) || []).filter((value) => !/^[A-Z]\s+\/\s+[A-Z]$/.test(value)).map(tight)
}
const functions =
  /^(?:[a-zA-Z]|[A-Z]{2,6}|[\p{Script=Greek}]+|exp|sqrt|log|ln|sin|cos|tan|lim|argmin|argmax|max|min|det|mod|sgn|var|cov|abs|softmax|relu|frac|sum|int)$/u
const call =
  /(?<![A-Za-z])(?:[fgh]|exp|sqrt|log|ln|sin|cos|tan|lim|argmin|argmax|max|min|det|mod|sgn|var|cov|abs|softmax|relu)\s*\([^()\n]{1,100}\)/gu
const arithmetic = /[\p{L}\d)](?:\s*[+×÷−]\s*|\s+-\s+)[(\p{L}\d]|^(?:d?\p{L})\s*\/\s*(?:d?\p{L})$/u
export function standaloneNotation(text) {
  const s = text.trim()
  if (!/\p{L}/u.test(s) || /^\p{Script=Greek}[\d₀-₉]*$/u.test(s)) return true
  if (s.startsWith('\\(') || s.startsWith('\\[') || s.startsWith('$')) {
    const parts = delimited(s)
    if (parts.length === 1 && parts[0] === s) return true
  }
  if (!/[=<>≈≃≠≡±∓∑∫∏≤≥∝∈∉⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(s) && !arithmetic.test(s) && !s.match(call)) return false
  return (s.replace(/\p{Script=Greek}/gu, ' ').match(/\p{L}+/gu) || []).every(
    (w) => functions.test(w) || product.test(w),
  )
}

// Only missing content, broken passage delimiters, or a direct refusal
// are unusable. A source that itself quotes a refusal may be translated.
const refusal =
  /^(?:(?:(?:I['’]m |I am )?sorry[,!:.\s]+(?:but )?)?I (?:can(?:not|['’]t)|am unable to) (?:provide (?:a |the )?translation|translate (?:this|that|the (?:requested|provided))\b)|(?:对不起|很抱歉|抱歉)[，,。！\s]*(?:我|本模型)?(?:无法|不能)(?:为您|为你)?(?:翻译|提供译文|提供翻译)|我(?:无法|不能)翻译(?:这|该)(?:一)?(?:段|篇|份|个)(?:文字|文本|内容|文章|文档|请求|材料))/iu
export function contentIssue(text) {
  if (typeof text !== 'string' || !/[^\s\p{Cf}\p{Cc}]/u.test(text)) return 'content'
  if (/⟦PV|PV\d+⟧/.test(text)) return 'marker'
}
export function responseIssue(source, output) {
  const invalid = contentIssue(output)
  if (invalid) return invalid
  if (refusal.test(output.trim()) && !refusal.test(source.trim())) return 'refusal'
}

export function integrityIssue(source, translated) {
  const a = normalize(source),
    b = normalize(translated)
  if (
    !same(
      Array.from(a.matchAll(romanTable), (m) => m[1]),
      Array.from(b.matchAll(romanTable), (m) => m[1]),
    )
  )
    return 'reference'
  if (/\d/.test(a)) {
    if (
      !same(matches(a, exponent), matches(b, exponent)) ||
      !same(matches(a, separatedSign), matches(b, separatedSign))
    )
      return 'number'
    const left = quantities(a),
      right = quantities(b)
    if (!same(left.references, right.references)) return 'reference'
    if (!same(left.measures, right.measures)) return 'unit'
  }
  if (
    !same(matches(a, symbols), matches(b, symbols)) ||
    !same(delimited(a).map(tight), delimited(b).map(tight)) ||
    !same(matches(a, call), matches(b, call)) ||
    !same(expressions(a), expressions(b))
  )
    return 'formula'
  return null
}

// Original UTF-16 offsets for typesetting. Here a missed match only allows
// ordinary wrapping; no glyph is changed or inferred.
export function scientificSpans(text) {
  const ranges = []
  const units = text.replaceAll('µ', 'μ')
  for (const pattern of [
    measurement,
    exponent,
    pointer,
    romanTable,
    bracketed,
    expression,
    call,
    /(?:第\s*(?:\d+|[零一二三四五六七八九十]+)\s*[页頁]|\b(?:page|p\.)\s*\d+|\d+(?:\.\d+)?\s*[℃℉])/giu,
  ]) {
    for (const m of units.matchAll(pattern)) ranges.push([m.index, m.index + m[0].length])
  }
  return ranges.sort((a, b) => a[0] - b[0])
}
