'use strict'
// Keep system instructions stable across turns. The per-question method lives
// in a separate field so a Codex thread can be reused without stale advice.
const methods = [
  [
    'ablation',
    /消融|移除|归因|单独贡献|\b(?:ablations?|solely|remove[ds]?|dropping|attribute[ds]?)\b/i,
    'Compare the baseline against the row that removes ONLY the target. If the proposed pair also changes another factor, answer no to sole attribution. Name that other change and the better matched pair.',
  ],
  [
    'math',
    /公式|方程|推导|求导|\b(?:deriv(?:e|ation)|equations?|formulae?|gradient)\b/i,
    'Define the symbols and assumptions first. Explain each transformation. Flag missing steps and ambiguous notation.',
  ],
  [
    'results',
    /实验|结果|核对|显著|得分|数值|百分比|表\s*\d|\b(?:results?|experiments?|accuracy|scores?|table|p-value|percentage[s]?|difference|error bars?)\b/i,
    'Check the row, column, split and metric. Preserve units and precision. Distinguish reported values from arithmetic. Never infer a missing significance test.',
  ],
  [
    'figure',
    /图\s*\d|图像|原图|坐标轴|图示|\b(?:fig(?:ure)?s?\.?|diagram|chart|plot)\b/i,
    'Use the caption, labels and surrounding text. Say when a detail requires an unseen plot or lies outside the crop.',
  ],
  [
    'comparison',
    /区别|相比|比较|对比|相关工作|\b(?:versus|compar\w+|differ\w*|contrast|related work)\b/i,
    'Compare on the same criterion. Mark unavailable evidence for either side. Do not transfer results between datasets.',
  ],
  [
    'critique',
    /贡献|局限|不足|弱点|混淆|因果|\b(?:limitations?|contributions?|confound\w*|causal\w*|critique|weakness\w*)\b/i,
    'Pair each claim with its support and one boundary. Separate limitations the authors state from your own concerns.',
  ],
  [
    'hypothesis',
    /假设|研究灵感|后续研究|下一步|\b(?:hypothes[ei]s|future work|research ideas?)\b/i,
    'Label proposed ideas as hypotheses, not findings. Include the observation behind each and one way it might be wrong.',
  ],
  [
    'method',
    /流程|方法|架构|原理|训练|\b(?:method\w*|architecture|training|how|algorithm|procedure|pipeline)\b/i,
    'Follow the relevant input, operation and output. Distinguish training from inference when applicable.',
  ],
  [
    'overview',
    /概述|概括|总结|主旨|读懂|\b(?:summari[sz]\w*|overview|main idea|takeaway)\b/i,
    'State the problem, approach and strongest supported result. Give one limit. Do not generalize excerpts to the entire study.',
  ],
  [
    'concept',
    /通俗|是什么|解释|入门|\b(?:define|explain|beginner|intuition|means?)\b/i,
    'Start with a simple explanation in context. Keep qualifications. Label analogies as illustrations.',
  ],
]
function researchPlan(question, image, tableAligned = false) {
  const query = String(question || '').slice(0, 4096)
  const chosen = methods.filter(([tag, re]) => (image && tag === 'figure') || re.test(query)).slice(0, 2)
  const table = tableAligned && !image && /(?:\btables?\s+|表\s*)[sS]?\d/i.test(query)
  const guide = table
    ? ' Report each requested row by name and pair each requested column with its printed value, including units and uncertainty. Treat a dash or absent cell as missing. Check section headings when row names repeat.'
    : ''
  return {
    tasks: chosen.map(([name]) => name),
    purpose:
      (chosen.map(([, , hint]) => hint).join(' ') || 'Answer the specific question briefly.') + guide,
  }
}

function excerpt(content, length) {
  if (content.length <= length) return content
  const cut = Math.floor(length * 0.7)
  // Preserve the conclusion at the end of long replies, including citations.
  return (
    content.slice(0, cut).replace(/[\uD800-\uDBFF]$/, '') +
    ' […] ' +
    content.slice(cut - length + 5).replace(/^[\uDC00-\uDFFF]/, '')
  )
}

function conversation(messages) {
  if (!Array.isArray(messages)) return { history: [] }
  const history = [],
    earlier = []
  let space = 16000
  for (let i = messages.length - 1; i > 0; i--) {
    const reply = messages[i],
      ask = messages[i - 1]
    if (
      reply?.role !== 'assistant' ||
      ask?.role !== 'user' ||
      reply.scope === 'compare' ||
      ask.scope === 'compare' ||
      reply.compare != null ||
      ask.compare != null ||
      reply.partial ||
      ask.partial ||
      typeof ask.content !== 'string' ||
      typeof reply.content !== 'string' ||
      !reply.content.trim() ||
      !ask.content.trim()
    )
      continue
    i--
    if (history.length < 12 && space >= 1000) {
      const question = excerpt(ask.content, Math.min(3200, Math.floor(space / 2)))
      const answer = excerpt(reply.content, Math.min(6000, space - question.length))
      history.unshift({ role: 'user', content: question }, { role: 'assistant', content: answer })
      space -= question.length + answer.length
    } else {
      // Extract questions, not old generated claims, as a limited memory of
      // earlier topics. No extra request, and no mutation of saved messages.
      earlier.unshift(excerpt(ask.content, 180))
      if (earlier.length === 6) break
    }
  }
  return { history, ...(earlier.length && { earlier }) }
}
// Repeat only labels independently supplied by the caller. Never generate
// page hints by extracting strings from the untrusted paper itself.
function answerGuide(sourcePages, lang) {
  const labels =
    Array.isArray(sourcePages) && sourcePages.length <= 12
      ? [...new Set(sourcePages.filter((n) => Number.isSafeInteger(n) && n > 0))]
          .map((n) => '[p. ' + n + ']')
          .join(' ')
      : ''
  return lang === 'en'
    ? 'Give a direct answer in English. Cite supporting pages inline, copying the exact page labels. If evidence is missing, say so without guessing.' +
        (labels ? ' Available page labels: ' + labels : '')
    : '用简体中文直接回答。在结论旁原样标注所依据的页码。证据不足时说明缺了什么，勿猜测。' +
        (labels ? '可用页码 ' + labels : '')
}
module.exports = { researchPlan, conversation, answerGuide }
