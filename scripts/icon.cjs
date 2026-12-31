const fs = require('fs'),
  { Resvg } = require('@resvg/resvg-js')
;(async () => {
  fs.mkdirSync('build/icon.iconset', { recursive: true })
  for (let s of [16, 32, 128, 256, 512])
    for (let k of [1, 2]) {
      const file = 'build/icon.iconset/icon_' + s + 'x' + s + (k === 2 ? '@2x' : '') + '.png'
      fs.writeFileSync(
        file,
        new Resvg(fs.readFileSync('build/mark.svg'), { fitTo: { mode: 'width', value: s * k } })
          .render()
          .asPng(),
      )
    }
  fs.writeFileSync(
    'build/icon.ico',
    await (
      await import('png-to-ico')
    ).default(
      ['256x256', '128x128', '32x32@2x', '32x32', '16x16'].map(
        (n) => 'build/icon.iconset/icon_' + n + '.png',
      ),
    ),
  )
  if (process.platform === 'darwin')
    require('child_process').execFileSync('iconutil', ['-c', 'icns', 'build/icon.iconset'])
})()
