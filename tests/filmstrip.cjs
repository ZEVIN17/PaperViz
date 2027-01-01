// QA recordings. Preserve presentation timestamps from real Chrome frames.
// No desktop-wide capture. Keep raw frames and intermediate clips local.
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process')
module.exports = async function record(p, name) {
  const folder = fs.mkdtempSync(path.resolve('tmp', 'capture-' + name + '-'))
  const stream = await p.context().newCDPSession(p)
  const frames = []
  stream.on('Page.screencastFrame', (f) => {
    stream.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
    const file = frames.length + '.jpg'
    fs.writeFileSync(path.join(folder, file), Buffer.from(f.data, 'base64'))
    frames.push({ file, time: f.metadata.timestamp })
  })
  await stream.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 89,
    maxWidth: 1560,
    maxHeight: 1000,
    everyNthFrame: 2,
  })
  return async () => {
    await stream.send('Page.stopScreencast')
    await stream.detach()
    if (frames.length < 2) throw Error('Not enough frames')
    const list = frames
      .map(
        ({ file, time }, i) =>
          'file ' + file + '\nduration ' + Math.max(0.001, (frames[i + 1]?.time || time + 0.5) - time),
      )
      .join('\n')
    fs.writeFileSync(path.join(folder, 'frames.txt'), list + '\n')
    const out = path.resolve('tmp', name + '.mp4')
    execFileSync(
      process.env.FFMPEG || 'ffmpeg',
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'frames.txt',
        '-fps_mode',
        'vfr',
        '-vf',
        'pad=ceil(iw/2)*2:ceil(ih/2)*2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'veryfast',
        out,
      ],
      { cwd: folder },
    )
    return {
      frames: frames.length,
      span: frames.at(-1).time - frames[0].time,
      sha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(out)).digest('hex'),
    }
  }
}
