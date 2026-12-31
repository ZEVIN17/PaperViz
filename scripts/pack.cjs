const { build, Platform, Arch } = require('electron-builder'),
  fs = require('node:fs')
let mac = process.argv[2] === 'mac'
const local =
  'tmp/binaries/electron-v' +
  require('electron/package.json').version +
  '-' +
  (mac ? 'darwin-arm64' : 'win32-x64') +
  '.zip'
build({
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
}).catch((e) => {
  console.error(e)
  process.exitCode = 1
})
