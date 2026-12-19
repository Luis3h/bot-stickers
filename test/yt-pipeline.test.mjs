import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  MAX_AUDIO_BYTES,
  audioPlanFor,
  buildAudioArgs,
  cacheKeyFor,
  configureMusicCache,
  exceedsMaxDuration,
  readMusicCache,
  removeMusicCache,
  sweepMusicCache,
  touchMusicCache,
  writeMusicCache,
} from '../utils/ytmusic.js'
import { createPrefetchQueue } from '../utils/yt-prefetch.js'

const ID = 'BSTsnWoslP4'
const URL = `https://music.youtube.com/watch?v=${ID}`

test('el audio se descarga con el selector de menor bitrate y sin playlist', () => {
  const args = buildAudioArgs('C:/tmp/yt', URL, { fragments: true })

  assert.ok(args.includes('--no-playlist'))
  const format = args.indexOf('-f')
  assert.equal(args[format + 1], 'bestaudio[abr<=70]/bestaudio[ext=m4a]/bestaudio')
  const max = args.indexOf('--max-filesize')
  assert.equal(args[max + 1], String(MAX_AUDIO_BYTES))
  assert.ok(args.includes('--socket-timeout'))
  assert.ok(args.includes('-N'))
  assert.equal(args.at(-1), URL)
  assert.ok(!args.includes('-x'), 'no debe pedir conversion a mp3')
})

test('sin fragmentos no se pasa -N', () => {
  const args = buildAudioArgs('C:/tmp/yt', URL, { fragments: false })
  assert.ok(!args.includes('-N'))
})

test('un contenedor opus se remuxea a ogg y un m4a se envia tal cual', () => {
  assert.deepEqual(audioPlanFor('.webm'), { action: 'remux', ext: '.ogg' })
  assert.deepEqual(audioPlanFor('.opus'), { action: 'remux', ext: '.ogg' })
  assert.deepEqual(audioPlanFor('.ogg'), { action: 'remux', ext: '.ogg' })
  assert.deepEqual(audioPlanFor('.m4a'), { action: 'keep', ext: '.m4a' })
  assert.deepEqual(audioPlanFor('.mp3'), { action: 'keep', ext: '.mp3' })
})

test('una mezcla demasiado larga se rechaza antes de descargar', () => {
  assert.equal(exceedsMaxDuration(126), false, 'cancion corta')
  assert.equal(exceedsMaxDuration(559), false, 'cancion de 9 min')
  assert.equal(exceedsMaxDuration(10877), true, 'mezcla de 3 h')
  assert.equal(exceedsMaxDuration(0), false, 'duracion desconocida no bloquea')
})

test('la clave de cache sale del id del video', () => {
  assert.equal(cacheKeyFor(URL), ID)
  assert.equal(cacheKeyFor('https://youtu.be/BSTsnWoslP4'), ID)
  assert.equal(cacheKeyFor('ytsearch1:algo'), '')
})

test('la cache guarda, lee y vence por tiempo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cache-'))
  configureMusicCache({ dir, ttlMs: 1000, maxBytes: 1024 * 1024 })

  try {
    const audio = Buffer.from('ID3 audio de prueba')
    writeMusicCache(ID, { audio, ext: 'mp3', now: 1000 })

    const hit = readMusicCache(ID, { now: 1500 })
    assert.ok(hit)
    assert.equal(hit.ext, 'mp3')
    assert.deepEqual(hit.audio, audio)

    assert.equal(readMusicCache(ID, { now: 2001 }), null, 'vence a los 1000 ms')
    assert.ok(!fs.existsSync(path.join(dir, `${ID}.mp3`)), 'al vencer se borra el archivo')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('tocar la cache alarga su vida (confirmacion tardia)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cache-'))
  configureMusicCache({ dir, ttlMs: 1000, maxBytes: 1024 * 1024 })

  try {
    writeMusicCache(ID, { audio: Buffer.from('abc'), ext: 'ogg', now: 0 })
    touchMusicCache(ID, { ttlMs: 5000, now: 900 })

    assert.ok(readMusicCache(ID, { now: 5899 }), 'sigue vivo tras el toque')
    assert.equal(readMusicCache(ID, { now: 5900 }), null, 'vence en el nuevo plazo')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('sweep borra vencidos y respeta el tope de tamaño', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cache-'))
  configureMusicCache({ dir, ttlMs: 1000, maxBytes: 10 })

  try {
    writeMusicCache('aaaa', { audio: Buffer.alloc(6, 1), ext: 'ogg', now: 0 })
    writeMusicCache('bbbb', { audio: Buffer.alloc(6, 2), ext: 'ogg', now: 0 })

    sweepMusicCache({ now: 0, maxBytes: 10 })
    assert.ok(fs.readdirSync(dir).length <= 2, 'deja solo lo que cabe en el tope')

    sweepMusicCache({ now: 5000 })
    assert.equal(fs.readdirSync(dir).length, 0, 'borra todo lo vencido')

    writeMusicCache('cccc', { audio: Buffer.from('x'), ext: 'ogg', now: 1 })
    removeMusicCache('cccc')
    assert.equal(fs.readdirSync(dir).length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('el prefetch corre una sola cancion a la vez', async () => {
  const queue = createPrefetchQueue({ now: () => 0 })
  let runs = 0
  const task = async () => {
    runs += 1
    return 'audio'
  }

  const first = queue.start('chat:a', task, { ttlMs: 1000 })
  assert.ok(first)
  assert.equal(queue.start('chat:b', task, { ttlMs: 1000 }), null, 'la segunda se descarta')

  assert.equal(await first.promise, 'audio')
  assert.equal(runs, 1)

  const second = queue.start('chat:b', task, { ttlMs: 1000 })
  assert.ok(second, 'al terminar la primera se libera el cupo')
  await second.promise
})

test('el prefetch vencido no se entrega', async () => {
  let now = 0
  const queue = createPrefetchQueue({ now: () => now })

  const first = queue.start('chat:a', async () => 'audio', { ttlMs: 1000 })
  await first.promise

  now = 1001
  assert.equal(queue.take('chat:a'), null, 'pasados 5 min se descarta')

  now = 0
  const entry = queue.start('chat:b', async () => 'audio', { ttlMs: 1000 })
  assert.equal(queue.take('chat:b'), entry, 'vigente se entrega')
  assert.equal(queue.take('chat:b'), null, 'solo una vez')
  await entry.promise
})
