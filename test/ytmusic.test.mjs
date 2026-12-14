import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAudioAttempts, extractYoutubeVideoId } from '../utils/ytmusic.js'

const ID = 'BSTsnWoslP4'

test('extractYoutubeVideoId reconoce links de YouTube Music y youtu.be', () => {
  assert.equal(extractYoutubeVideoId(`https://music.youtube.com/watch?v=${ID}`), ID)
  assert.equal(extractYoutubeVideoId(`https://youtu.be/${ID}`), ID)
  assert.equal(extractYoutubeVideoId('Bohemian Rhapsody'), null)
})

test('buildAudioAttempts reintenta con youtube.com y sin fragmentos', () => {
  const attempts = buildAudioAttempts(`https://music.youtube.com/watch?v=${ID}`)

  assert.deepEqual(attempts, [
    { target: `https://music.youtube.com/watch?v=${ID}`, fragments: true },
    { target: `https://www.youtube.com/watch?v=${ID}`, fragments: true },
    { target: `https://www.youtube.com/watch?v=${ID}`, fragments: false },
  ])
})

test('buildAudioAttempts usa el link tal cual si no es un video de YouTube', () => {
  const attempts = buildAudioAttempts('ytsearch1:algo')

  assert.deepEqual(attempts, [
    { target: 'ytsearch1:algo', fragments: true },
    { target: 'ytsearch1:algo', fragments: false },
  ])
})

test('buildAudioAttempts no inventa intentos sin URL', () => {
  assert.deepEqual(buildAudioAttempts(''), [])
  assert.deepEqual(buildAudioAttempts(null), [])
})
