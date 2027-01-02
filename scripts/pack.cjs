const { build, Platform, Arch } = require('electron-builder'),
  fs = require('node:fs')
let mac = process.argv[2] === 'mac'
const local =
  'tmp/binaries/electron-v' +
  require('electron/package.json').version +
  '-' +
  (mac ? 'darwin-arm64' : 'win32-x64') +
  '.zip'
// The Windows .cmd launcher in the 3.12 bundle reparses quoted NSIS commands.
// Give electron-builder its native Bin/makensis.exe layout with the same bundled
// compiler, plugins and elevation helper. Keep the shared download cache intact.
async function nativeCompiler() {
  if (mac || process.platform !== 'win32' || process.env.ELECTRON_BUILDER_NSIS_DIR) return
  const path = require('node:path')
  const os = require('node:os')
  const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows')
  const { toolsets } = require('js-yaml').load(fs.readFileSync('electron-builder.yml', 'utf8'))
  const compiler = await getMakeNsisPath(toolsets.nsis)
  if (path.extname(compiler.path).toLowerCase() !== '.cmd') return
  const root = path.dirname(compiler.path)
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'paperviz-nsis-'))
  try {
    fs.cpSync(path.join(root, 'windows'), tools, { recursive: true })
    fs.copyFileSync(path.join(root, 'elevate.exe'), path.join(tools, 'elevate.exe'))
    fs.accessSync(path.join(tools, 'Bin', 'makensis.exe'))
    process.env.ELECTRON_BUILDER_NSIS_DIR = tools
    return tools
  } catch (error) {
    fs.rmSync(tools, { recursive: true, force: true, maxRetries: 3 })
    throw error
  }
}

async function pack() {
  process.env.PV_EDITION = require('../desktop/version-label.cjs')(require('../package.json').version)
  const tools = await nativeCompiler()
  try {
    await build({
      targets: (mac ? Platform.MAC : Platform.WINDOWS).createTarget(
        mac ? 'dmg' : 'nsis',
        mac ? Arch.arm64 : Arch.x64,
      ),
      config: {
        extends: './electron-builder.yml',
        ...(mac && !process.env.PV_SIGN
          ? { mac: { identity: '-', hardenedRuntime: false, notarize: false } }
          : {}),
        ...(fs.existsSync(local) ? { electronDist: 'tmp/binaries' } : {}),
      },
      publish: 'never',
    })
  } finally {
    if (tools) {
      delete process.env.ELECTRON_BUILDER_NSIS_DIR
      fs.rmSync(tools, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}

pack().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
