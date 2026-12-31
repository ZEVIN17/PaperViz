'use strict'
// Run the official CLI's model-input preview in a disposable profile. Never send a model turn.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { Resvg } = require('@resvg/resvg-js')
const { findCodex } = require('../../desktop/connect/codex.cjs')
const root = path.resolve(__dirname, '../..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-pdf-'))
try {
  const exe = findCodex()
  assert(exe, 'Install the official Codex CLI to run this test.')
  const env = {
    PATH: process.env.PATH,
    HOME: temp,
    USERPROFILE: temp,
    CODEX_HOME: path.join(temp, 'codex'),
    CFFIXED_USER_HOME: temp,
  }
  fs.mkdirSync(env.CODEX_HOME)
  fs.writeFileSync(
    path.join(env.CODEX_HOME, 'config.toml'),
    'cli_auth_credentials_store = "file"\nweb_search = "disabled"\ncheck_for_update_on_startup = false\n[analytics]\nenabled=false\n',
  )
  const call = (...args) =>
    execFileSync(exe, args, { cwd: temp, env, timeout: 15000, encoding: 'utf8', maxBuffer: 4096000 })
  const report = {
    recordedAt: new Date().toISOString(),
    version: call('--version').trim(),
    modelTurns: 0,
    command: 'codex debug prompt-input -i <fixture> -- "Read this sample."',
  }
  for (const preview of [false, true]) {
    const schema = path.join(temp, preview ? 'experimental' : 'schema')
    call('app-server', 'generate-json-schema', ...(preview ? ['--experimental'] : []), '--out', schema)
    const params = JSON.parse(fs.readFileSync(path.join(schema, 'v2/TurnStartParams.json')))
    const types = params.definitions.UserInput.oneOf.flatMap((t) => t.properties.type.enum)
    assert(
      !types.some((t) => /file|pdf/i.test(t)),
      'A new file type is present. Re-evaluate direct PDF input.',
    )
    report[preview ? 'experimentalInputTypes' : 'inputTypes'] = types
  }
  const pdf = fs.readFileSync(path.join(root, 'sample/The-Reading-Gap.pdf'))
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  report.pdfSHA256 = createHash('sha256').update(pdf).digest('hex')
  function preview(file, bytes) {
    const p = path.join(temp, file)
    fs.writeFileSync(p, bytes)
    const result = JSON.parse(call('debug', 'prompt-input', '-i', p, '--', 'Read this sample.')).at(-1)
    const types = result.content.map((r) => r.type)
    const preparationError = JSON.stringify(result).includes('images.preparation_error')
    return { file, bytes: bytes.length, types, preparationError }
  }
  const png = new Resvg(fs.readFileSync(path.join(root, 'build/mark.svg')), {
    fitTo: { mode: 'width', value: 96 },
  })
    .render()
    .asPng()
  report.control = preview('mark.png', png)
  report.sample = preview('The-Reading-Gap.pdf', pdf)
  assert(
    report.control.types.includes('input_image') && !report.control.preparationError,
    'PNG positive control did not reach the image input.',
  )
  assert(
    report.sample.preparationError && !report.sample.types.some((t) => /image|file/.test(t)),
    'CLI behavior changed. Recheck current file support before recording.',
  )
  fs.writeFileSync(
    path.join(root, 'docs/connect/codex-inputs.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  console.log(report)
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
