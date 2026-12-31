// Exact labels only. Scope heuristics flag comparisons for human review.
const citation = /(?:fig(?:ure)?\.?|table|eq(?:uation)?\.?|图|表|式)\s*\(?(?:\d+[a-z]?|[IVX]+)\)?|\[\d+\]/gi
export function labels(text) {
  return [...text.matchAll(citation)].map((m) =>
    m[0]
      .toLowerCase()
      .replace(/[\s.()]/g, '')
      .replace(/^figure|^图/, 'fig')
      .replace(/^表/, 'table')
      .replace(/^equation|^式/, 'eq'),
  )
}
export function references(pages, item) {
  const tag = labels(item.text)[0] || 'eq' + (item.text.match(/^\((\d+)\)$/)?.[1] || '?')
  return pages.flatMap(
    (p) =>
      p?.blocks
        ?.filter((b) => b.text !== item.text && labels(b.text).includes(tag))
        .map((b) => ({ page: p.num, ...b })) || [],
  )
}
// "Both datasets" and "only 10 samples" describe the evidence, not
// the intervention. Require a change cue in the same clause. Mixed comparisons
// and negations leave the reader with the neutral source link.
const joint = [
  /\b(?:joint|combined|whole[- ]system) (?:ablation|intervention|change|removal|modification)\b/i,
  /\b(?:both|jointly|simultaneously)\b(?: [\w-]+){0,4} (?:changed|removed|disabled|replaced|varied|ablated|modified)\b/i,
  /\b(?:chang(?:e[ds]?|ing)|remov(?:e[ds]?|ing)|disabled?|ablated?|replaced?|modified) (?:both|the entire|the whole)\b/i,
  /(?:同时|共同|一并|联合|整体)(?:移除|去掉|改变|更改|切换|替换|变化|禁用|消融)|(?:多项|两项|两个组件|多个组件)(?:同时)?(?:变化|改变|移除)/,
]
const single = [
  /\b(?:single|isolated) (?:change|ablation|intervention|modification)\b/i,
  /\b(?:only|alone)\b(?: [\w-]+){0,4} (?:changed|removed|disabled|replaced|varied|ablated|modified)\b/i,
  /\b(?:chang(?:e[ds]?|ing)|remov(?:e[ds]?|ing)|disabled?|ablated?|replaced?|modified|vary) only\b/i,
  /(?:仅仅?|只|单独)(?:移除|去掉|改变|更改|切换|替换|禁用|消融)|单一(?:改动|变化|改变)/,
]
const uncertain =
  /\b(?:no|not|cannot|never|neither|without|could|might|would|should|may|whether|if|unclear|uncertain|unconfirmed|unknown|unlikely)\b|n['’]t\b|未|没|不|并非|假如|如果|可以尝试|无法|是否|难以|尚待|可能|[?？]/i

export function scope(text) {
  let result
  // A period in "Fig. 3" or a decimal cannot end a negation. Keep the
  // question mark with its sentence so it does not become an assertion.
  const sentences = text
    .replace(/\s+/g, ' ')
    .replace(/\b(figs?|figures?|tabs?|eqs?|secs?|refs?)\.(?=\s*\(?[A-Z]?\d|\s+[IVX]+\b)/gi, '$1')
    .replace(/\b(?:e\.g|i\.e)\./gi, ' ')
    .replace(/(\d)\.(?=\d)/g, '$1_')
  for (const clause of sentences.split(/(?<=[。！？.!?;；])/u)) {
    if (uncertain.test(clause)) continue
    if (joint.some((re) => re.test(clause))) {
      if (result === 'single') return 'unknown'
      result = 'joint'
    }
    if (single.some((re) => re.test(clause))) {
      if (result === 'joint') return 'unknown'
      result = 'single'
    }
  }
  return result || 'unknown'
}
