'use strict'

// A standalone reading has no words to translate. Require a horizontal
// separator and an explicit, case-sensitive symbol. Avoid ambiguous unit
// names (including pm in timetables), row labels and quantities embedded in prose.
const reading =
  /^[+\-−]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+\-−]?\d+)?[ \t\u00a0\u2009\u202f]+(?:[npµμm]?s|[nµμmck]?m|[nµμmk]?g|[nµμm]?mol|[nµμmd]?L|[kMG]?Hz|[kMG]?Pa|[nµμmkM]?[VW]|[mµμ]A|dB|°[CF])$/u

function standaloneReading(text) {
  return text.length <= 64 && reading.test(text.trim())
}

module.exports = { standaloneReading }
