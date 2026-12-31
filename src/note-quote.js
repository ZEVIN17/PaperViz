import { splitSelection } from './selection-pages.js'
// A citation belongs to the turn that used it. Model output stays plain text.
// Page numbers can coincide between two papers, so A and B get distinct URIs.
const pageNumber = (value) => Number.isSafeInteger(value) && value > 0
export function quoteHTML(id, input, escape, url) {
  const turns = Array.isArray(input.turns) ? input.turns : [input]
  return turns
    .map((s) => {
      // A saved question and its attached passage contain different text.
      // Page offsets belong to the latter, never to the question itself.
      const selection = s.selection ?? s
      const top = selection.rects?.[0]?.y ?? selection.y
      const y = Number.isFinite(top) ? Math.min(1, Math.max(0, top)) : 0
      const source = Array.isArray(s.sourcePages) ? s.sourcePages : [s.page]
      const pages = s.noSource ? [] : [...new Set(source.filter(pageNumber))]
      const parts = splitSelection(selection, pages)
      const b = s.compare
      const pair =
        typeof b?.paper === 'string' &&
        /^[a-f0-9]{64}$/.test(b.paper) &&
        b.paper !== id &&
        pageNumber(b.page)
      function anchor(owner, page, prefix, text = '') {
        const href = url(owner, { page, source: text })
        const first = Array.isArray(selection.rects)
          ? selection.rects.find((r) => r?.page === page)?.y
          : null
        const pos = Number.isFinite(first) ? Math.min(1, Math.max(0, first)) : s.page === page ? y : 0
        return (
          ' <a contenteditable="false" data-page="' +
          page +
          '" data-y="' +
          (owner === id ? pos : 0) +
          (owner === id && s.page === page && Number.isSafeInteger(s.block) && s.block >= 0
            ? '" data-block="' + s.block
            : '') +
          '" href="' +
          escape(href) +
          '">' +
          prefix +
          'p. ' +
          page +
          '</a>'
        )
      }
      return (
        '<blockquote>' +
        (s.image ? '<img alt="Figure" src="' + escape(s.image) + '">' : '') +
        escape(s.text).replaceAll('\n', '<br>') +
        (s.coverage ? '<br>' + escape(s.coverage) : '') +
        (s.warning ? '<br>' + escape(s.warning) : '') +
        (s.pageLabel && (pages.length || pair) ? '<br>' + escape(s.pageLabel) + ' ·' : '') +
        pages
          .map((page, i) =>
            anchor(
              id,
              page,
              pair ? 'A ' : '',
              parts?.[i] ??
                (page === s.page && !(pages.length > 1 && selection.rects?.length)
                  ? (s.source ?? s.text)
                  : ''),
            ),
          )
          .join('') +
        (pair ? anchor(b.paper, b.page, 'B ') : '') +
        '</blockquote><p><br></p>'
      )
    })
    .join('')
}
