import { test } from 'node:test'
import assert from 'node:assert/strict'
import { photoAudioArgs } from '../utils/ffmpeg.js'

test('el render de .fotoaudio limita hilos, usa preset rápido y faststart', () => {
  const args = photoAudioArgs({
    imagePath: 'foto.png',
    audioPath: 'audio',
    outputPath: 'video.mp4',
  })
  const valueOf = (flag) => args[args.indexOf(flag) + 1]

  assert.equal(valueOf('-threads'), '2')
  assert.equal(valueOf('-filter_threads'), '2')
  assert.equal(valueOf('-preset'), 'ultrafast')
  assert.ok(args.includes('-shortest'))
  assert.equal(args.at(-1), 'video.mp4')
})
