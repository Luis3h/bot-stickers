import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSongAudioContent,
  deliverSongAudio,
  detectAudioMimetype,
  songDeliveryText,
  songReplyOptions,
  songRequestQuoteOf,
} from '../commands/yt.js'

function bytes(text) {
  return Buffer.from(text, 'latin1')
}

test('detecta el mimetype por la firma real del audio', () => {
  assert.equal(detectAudioMimetype(bytes('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000')), 'audio/mpeg')
  assert.equal(detectAudioMimetype(bytes('OggS\u0000\u0002\u0000\u0000')), 'audio/ogg; codecs=opus')
  assert.equal(detectAudioMimetype(Buffer.from([0, 0, 0, 0x20, ...bytes('ftypM4A ')])), 'audio/mp4')
  assert.equal(detectAudioMimetype(Buffer.concat([bytes('RIFF'), Buffer.alloc(4), bytes('WAVE')])), 'audio/wav')
  assert.equal(detectAudioMimetype(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])), 'audio/webm')
  assert.equal(detectAudioMimetype(bytes('fLaC\u0000\u0000')), 'audio/flac')
})

test('un buffer desconocido cae en audio/mpeg sin romper', () => {
  assert.equal(detectAudioMimetype(Buffer.from([0xff, 0xfb, 0x90, 0x00])), 'audio/mpeg')
  assert.equal(detectAudioMimetype(Buffer.alloc(0)), 'audio/mpeg')
})

test('el audio se manda solo, sin externalAdReply', () => {
  const audio = bytes('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000')
  const song = { title: 'Mi cancion', artist: 'Artista Uno', duration: 125 }

  const content = buildSongAudioContent(audio, song)

  assert.equal(content.audio, audio)
  assert.equal(content.ptt, false)
  assert.equal(content.mimetype, 'audio/mpeg')
  assert.equal(content.seconds, 125)
  assert.equal(content.contextInfo, undefined, 'WhatsApp descarta audios con externalAdReply')
})

test('un audio sin duracion no inventa el campo seconds', () => {
  const content = buildSongAudioContent(bytes('ID3'), { title: 'X' })

  assert.equal(content.ptt, false)
  assert.equal(content.seconds, undefined)
})

test('la cita del progreso es la peticion original, no el "si"', () => {
  const requestQuote = { key: { id: 'pedido-1' }, message: { conversation: '.yt Mi cancion' } }

  assert.equal(songRequestQuoteOf({ requestQuote }), requestQuote)
  assert.deepEqual(songReplyOptions({ requestQuote }), { quoted: requestQuote })
})

test('sin peticion original no se inventa una cita', () => {
  assert.equal(songRequestQuoteOf({}), null)
  assert.equal(songRequestQuoteOf({ requestQuote: { key: {}, message: {} } }), null)
  assert.deepEqual(songReplyOptions({}), {})
})

test('si el audio se envia, recien ahi se confirma', async () => {
  const sent = []
  const result = await deliverSongAudio({
    send: async (content) => sent.push(content),
    audio: bytes('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000'),
    song: { title: 'Mi cancion' },
    fileName: 'Mi cancion.mp3',
  })

  assert.equal(result.outcome, 'audio')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].contextInfo, undefined)
  assert.equal(songDeliveryText(result.outcome), '✅ Listo, ahí va el audio.')
})

test('si el audio falla pero el archivo sale, no dice que mando el audio', async () => {
  const sent = []
  const result = await deliverSongAudio({
    send: async (content) => {
      sent.push(content)
      if (content.audio) throw new Error('audio rechazado')
    },
    audio: bytes('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000'),
    song: { title: 'Mi cancion' },
    fileName: 'Mi cancion.mp3',
  })

  assert.equal(result.outcome, 'document')
  assert.equal(sent.length, 2)
  assert.ok(sent[1].document)
  assert.notEqual(songDeliveryText(result.outcome), '✅ Listo, ahí va el audio.')
})

test('si no se pudo enviar nada, nunca anuncia el audio', async () => {
  const result = await deliverSongAudio({
    send: async () => {
      throw new Error('WhatsApp no dejo enviar')
    },
    audio: bytes('ID3'),
    song: { title: 'Mi cancion' },
    fileName: 'Mi cancion.mp3',
  })

  assert.equal(result.outcome, 'failed')
  assert.ok(!songDeliveryText(result.outcome).includes('ahí va el audio'))
})
