const { PDFDocument, StandardFonts, rgb } = require('pdf-lib'),
  fs = require('fs')
const colors = ['#223834', '#9d4927', '#69716b', '#edf1e9', '#fff5e5', '#d4d9d2', '#45746b'].map((s) =>
  rgb(
    ...s
      .slice(1)
      .match(/../g)
      .map((n) => parseInt(n, 16) / 255),
  ),
)
async function main() {
  const d = await PDFDocument.create(),
    fonts = await Promise.all(
      ['TimesRoman', 'TimesRomanBold', 'Helvetica', 'HelveticaBold', 'TimesRomanItalic'].map((k) =>
        d.embedFont(StandardFonts[k]),
      ),
    )
  d.setTitle('The Reading Gap')
  d.setAuthor('PaperViz Studio')
  d.setCreator('PaperViz')
  d.setCreationDate(new Date('2026-01-01Z'))
  d.setModificationDate(new Date('2026-01-01Z'))
  let page,
    n = 0
  function text(t, x, y, size = 14, f = 0, c = 0) {
    page.drawText(t, { x, y: 792 - y, size, font: fonts[f], color: colors[c] })
  }
  function rect(x, y, width, height, c) {
    page.drawRectangle({ x, y: 792 - y - height, width, height, color: colors[c] })
  }
  function para(t, y, size = 15, x = 57, w = 498) {
    let line = ''
    for (let word of t.split(' ')) {
      if (fonts[0].widthOfTextAtSize(line + ' ' + word, size) > w) {
        text(line, x, y, size)
        line = ''
        y += size * 1.39
      }
      line += (line ? ' ' : '') + word
    }
    text(line, x, y, size)
  }
  function head(title) {
    page = d.addPage([612, 792])
    n++
    text('P A P E R V I Z     /     R E A D I N G   S T U D I E S', 57, 43, 9, 3, 1)
    text('FIELD NOTE     01', 461, 43, 10, 3)
    rect(57, 56, 498, 1, 5)
    text(title, 56, 122, n === 1 ? 48 : 35, 1)
    rect(57, 731, 498, 1, 5)
    text('Illustrative paper   /   Simulated data   /   CC0', 57, 754, 10, 2, 2)
    text('0' + n, 535, 754, 12, 3)
  }
  head('The Reading Gap')
  text('Finding a sentence again after a detour to a figure', 57, 157, 22, 4, 2)
  text('PaperViz Studio     /     Methods & Materials', 57, 190, 12, 3, 1)
  rect(57, 218, 498, 139, 3)
  rect(57, 218, 3, 139, 6)
  text('ABSTRACT', 75, 245, 11, 3, 6)
  para(
    'A return anchor marks the sentence a reader left before inspecting a figure. We compare it with a page number in a simulated reading task (see Fig. 1). Faster returns alone cannot establish better comprehension.',
    272,
    15.5,
    75,
    454,
  )
  text('1    Where did I stop?', 57, 403, 24, 1)
  para(
    'A result on page three can change how we read the first paragraph. To check the claim we need both pages, yet looking away has a cost. A reader who knows the page may still have to scan the whole column.',
    440,
  )
  para(
    'In this example the same page has two plausible starting points. The second contains the qualification that limits the claim. Returning to the first may hide that distinction.',
    528,
  )
  text('What would count as evidence of understanding?', 57, 636, 19, 4, 1)
  para(
    'We separate the time needed to find a sentence from the ability to explain it. The simulated observations concern only the first outcome.',
    669,
  )
  head('2    A paired reading task')
  para(
    'Each trial begins with a highlighted sentence. The reader visits the comparison on page three, checks one value and returns to the text. The timer stops at the original sentence.',
    178,
  )
  text('2.1   Two routes', 57, 287, 22, 1)
  para(
    'The page condition stores the document and page number. The anchor condition also stores a short quotation and its location. Both conditions show the same figure at the same size.',
    324,
  )
  text('2.2   Measuring the gap', 57, 435, 22, 1)
  para(
    'Let P be the time to return using the page and A the time using the anchor. A positive difference means that the second route was faster.',
    474,
  )
  rect(57, 535, 498, 66, 4)
  text('D  =  P  -  A', 239, 578, 23, 4, 1)
  text('(1)', 506, 576, 14, 0)
  para(
    'All four pairs are constructed for this example. No people participated. The numbers illustrate how to check the arithmetic in Table 1.',
    656,
  )
  head('3    Two ways back')
  rect(57, 151, 498, 212, 3)
  for (let j = 0; j < 2; j++) {
    let y = 184 + j * 93
    text(j ? 'Return anchor' : 'Page number', 76, y + 24, 14, 3, j ? 6 : 1)
    for (let [i, label] of ['Text', 'Figure', 'Text'].entries()) {
      let x = 215 + i * 119
      rect(x, y, 63, 56, 5)
      rect(x + 1, y + 1, 61, 54, 4)
      for (let l = 0; l < 5; l++)
        rect(
          x + 8,
          y + 9 + l * 9,
          47,
          (l === 3 && (!i || (i === 2 && j))) || (i === 2 && !j && !l) ? 4 : 1.4,
          (l === 3 && !i) || (l === 3 && i === 2 && j) ? 6 : i === 2 && !j && !l ? 1 : 5,
        )
      if (i === 1) {
        rect(x + 6, y + 4, 51, 48, 4)
        for (let k = 0; k < 4; k++) rect(x + 10 + 12 * k, y + 35 - k * 7, 7, 11 + k * 7, 6)
      }
      if (i !== 2) {
        rect(x + 73, y + 27, 31, 1.5, 2)
        text('>', x + 100, y + 32, 14, 3, 2)
      }
    }
  }
  text('Fig. 1.   The page is the same. The landing line differs.', 57, 390, 16, 1)
  text('Table 1.   Return time in seconds (simulated)', 57, 452, 18, 1)
  ;[
    ['Route', 'Trial 1', 'Trial 2', 'Trial 3', 'Trial 4', 'Mean'],
    ['Page number', '12', '14', '10', '12', '12'],
    ['Return anchor', '5', '7', '6', '6', '6'],
  ].forEach((row, i) => {
    let y = 474 + i * 34
    rect(57, y, 498, 1, 5)
    row.forEach((s, j) =>
      text(s, [64, 210, 282, 354, 426, 501][j], y + 23, 12, i && j !== 5 ? 2 : 3, i === 2 ? 6 : 0),
    )
  })
  rect(57, 576, 498, 1, 5)
  para(
    'The mean difference is 6 seconds. This comparison changes the entire return mechanism. It cannot isolate the effect of the quotation from the effect of position.',
    626,
  )
  head('4    What the table leaves out')
  para(
    'The shorter route in Fig. 1 locates the sentence more quickly. A shorter search might help a reader keep a question in mind. That possibility remains untested.',
    183,
  )
  text('A different experiment', 57, 296, 22, 1)
  para(
    'To test comprehension, ask readers to explain an unfamiliar qualification without looking back. Score answers independently of search time. To isolate location, keep the quotation fixed and vary only the landing point.',
    337,
  )
  text('Limits of the example', 57, 476, 22, 1)
  para(
    'Four constructed pairs cannot support a population estimate. The figure is a schematic, not a recording of eye movements. Neither route has been tested on scans or lost originals in this example.',
    516,
  )
  text('References', 57, 643, 20, 1)
  text('[1]   PaperViz Studio. Paired trial data. Table 1 of this example, p. 3.', 57, 682, 14, 0)
  fs.writeFileSync('sample/The-Reading-Gap.pdf', await d.save())
}
main()
