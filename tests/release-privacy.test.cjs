const test = require('node:test')
const assert = require('node:assert/strict')
const { containsPrivateData } = require('../scripts/private-data.cjs')
const user = '/' + 'Users' + '/reader/'
const home = '/' + 'home' + '/analyst/'
const paper = '[Paper](https://lab.example.edu' + home + 'paper.pdf)'
const token = 'sk-' + 'x'.repeat(36)
for (const [name, text, sensitive, file = 'research.md'] of [
  ['public citation', paper, false],
  ['several citations', paper + '\n' + paper, false],
  ['local path next to citation', paper + ' ' + user + 'note.md', true],
  ['local path before citation', home + 'draft ' + paper, true],
  ['file URL', '[Draft](file://' + user + 'draft)', true],
  ['local Markdown link', '[Draft](' + home + 'draft)', true],
  ['path in a query string', '[Draft](https://site.example/a?f=' + home + 'draft)', true],
  ['nested home path', '[Draft](https://site.example' + home + 'data' + user + 'draft)', true],
  ['key inside a citation', paper.replace('paper.pdf', token), true],
  ['key in bundled code', token, true, 'app.js'],
  ['citation syntax in code', paper, true, 'app.js'],
  ['macOS home directory', user, true, 'app.css'],
  ['Linux home directory', home, true, 'data.json'],
  ['Windows profile', ['C:', 'Users', 'reader', 'draft'].join('\\'), true],
  ['system temp directory', '/' + 'private/var/' + 'folders/xx', true],
  ['private key header', '-----BEGIN ' + 'RSA PRIVATE KEY-----', true],
  ['relative guide', '[Guide](docs/GUIDE.md)', false],
  ['regular package path', 'sample/PaperViz-Guide-en.pdf', false, 'catalog.json'],
])
  test('Release privacy · ' + name, () => assert.equal(containsPrivateData(file, text), sensitive))
