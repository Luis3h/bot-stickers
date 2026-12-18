import { test } from 'node:test'
import assert from 'node:assert/strict'
import { proto } from '@whiskeysockets/baileys'
import {
  almostStaticPlan,
  fitWebpLong,
  patchSoundStickerProto,
  sendSoundSticker,
  soundStickerAudioBytes,
} from '../utils/soundsticker.js'
import { audioBitrateAttempts, webpFrameCount } from '../utils/sound/media.js'
import { ensureAnimatedWebp } from '../utils/sound/encode.js'
import { SEARCH_ENCODE_TIMEOUT_MS, WEBP_COMPRESSION_LEVEL } from '../utils/sound/constants.js'

// Activa el parche de encode/decode tal como lo hace index.js al arrancar.
patchSoundStickerProto()

// WebP minimo (RIFF) con N chunks ANMF, o estatico (VP8) si frames=0.
function webpChunk(id, data) {
  const head = Buffer.alloc(8)
  head.write(id, 0, 'ascii')
  head.writeUInt32LE(data.length, 4)
  const pad = data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)
  return Buffer.concat([head, data, pad])
}

function webpBuffer(frames) {
  const chunks = []
  if (frames === 0) chunks.push(webpChunk('VP8 ', Buffer.from([1, 2, 3])))
  for (let i = 0; i < frames; i += 1) chunks.push(webpChunk('ANMF', Buffer.alloc(16, i)))
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks])
  const head = Buffer.alloc(8)
  head.write('RIFF', 0, 'ascii')
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

const SOUND_STICKER = {
  stickerMessage: {
    url: 'https://mmg.whatsapp.net/sticker',
    mediaKey: new Uint8Array([1, 2, 3]),
    mimetype: 'image/webp',
    isAnimated: true,
    fileLength: 1000,
    audioMessage: {
      url: 'https://mmg.whatsapp.net/audio',
      mediaKey: new Uint8Array([4, 5, 6]),
      mimetype: 'audio/ogg; codecs=opus',
      seconds: 7,
    },
  },
}

// Encoder falso: reproduce los pesos del log real de un Short de ~32 s y evita
// depender de ffmpeg en las pruebas unitarias.
function fakeLongEncoder({ rescueBytes, trimmedBytes = 0 } = {}) {
  const calls = []

  return {
    calls,
    async encode(input, settings) {
      calls.push({ ...settings })

      if (settings.size === 224 && settings.fps === 10) {
        return {
          sticker: {
            length: settings.quality >= 18 ? 1_097_436 : 945_794,
          },
        }
      }

      if (settings.size === 192 && settings.fps === 8) {
        if (settings.duration < 32 && trimmedBytes) {
          return { sticker: { length: trimmedBytes } }
        }

        return { sticker: { length: rescueBytes } }
      }

      throw new Error(`codificacion inesperada: ${JSON.stringify(settings)}`)
    },
  }
}

test('25-39s: si 224px no cabe, rescata a 192px/8fps en vez de fallar', async () => {
  const encoder = fakeLongEncoder({ rescueBytes: 700_000 })

  const fit = await fitWebpLong(
    'video.mp4',
    32,
    0,
    800_000,
    [224, 192],
    8,
    [10, 8],
    encoder.encode,
  )

  assert.equal(fit.fps, 8)
  assert.equal(fit.size, 192)
  assert.equal(fit.quality, 8)
  assert.equal(fit.duration, 32)
  assert.ok(
    encoder.calls.some((call) => call.size === 192 && call.fps === 8),
    'debe probar el piso 192px/8fps',
  )
})

test('25-39s: si ni el rescate cabe, recorta la duracion del video', async () => {
  const encoder = fakeLongEncoder({ rescueBytes: 900_000, trimmedBytes: 700_000 })

  const fit = await fitWebpLong(
    'video.mp4',
    32,
    0,
    800_000,
    [224, 192],
    8,
    [10, 8],
    encoder.encode,
  )

  assert.ok(fit.duration < 32, 'debe acortar el video')
  assert.equal(fit.fps, 8)
  assert.equal(fit.size, 192)
  assert.ok(
    encoder.calls.some((call) => call.duration < 32 && call.size === 192 && call.fps === 8),
    'debe reintentar el piso con menos duracion',
  )
})

test('webpFrameCount: distingue un webp animado de uno estatico', () => {
  assert.equal(webpFrameCount(webpBuffer(3)), 3)
  assert.equal(webpFrameCount(webpBuffer(1)), 1)
  assert.equal(webpFrameCount(webpBuffer(0)), 0)
})

test('encode animado: si el webp sale de 1 fotograma, reintenta a mas fps', async () => {
  const calls = []
  const encode = async (settings) => {
    calls.push(settings.fps)
    // A 4 fps el encoder devuelve una sola imagen; a 8 fps ya hay animacion.
    return webpBuffer(settings.fps >= 8 ? 8 : 1)
  }

  const result = await ensureAnimatedWebp(encode, { fps: 4 })

  assert.deepEqual(calls, [4, 8])
  assert.equal(webpFrameCount(result), 8)
})

test('encode animado: si sigue en 1 fotograma, falla en vez de enviar una imagen', async () => {
  const calls = []
  const encode = async (settings) => {
    calls.push(settings.fps)
    return webpBuffer(1)
  }

  await assert.rejects(
    () => ensureAnimatedWebp(encode, { fps: 8 }),
    (error) => error.code === 'WEBP_STATIC',
  )
  assert.deepEqual(calls, [8, 16], 'debe reintentar antes de rendirse')
})

test('audio Opus: 32k en clips cortos y 24k en los largos (antes 64k)', () => {
  assert.equal(audioBitrateAttempts(14)[0], 32)
  assert.equal(audioBitrateAttempts(20)[0], 28)
  assert.equal(audioBitrateAttempts(60)[0], 24)
  assert.ok(
    audioBitrateAttempts(14).every((kbps) => kbps <= 32),
    'ninguna pasada debe volver a 64k',
  )
})

test('video.fit: si el candidato ya usa >=75% del presupuesto, no hace otra pasada', async () => {
  const calls = []
  const encode = async (input, settings) => {
    calls.push({ ...settings })
    return { sticker: { length: 760_000 } }
  }

  const fit = await fitWebpLong(
    'video.mp4',
    32,
    0,
    950 * 1024,
    [224, 192],
    8,
    [10, 8],
    encode,
  )

  assert.equal(calls.length, 1, 'no debe intentar subir la calidad')
  assert.equal(fit.webp.sticker.length, 760_000)
  assert.equal(fit.fps, 10, 'los FPS no cambian')
})

test('video.fit: con presupuesto libre, la mejora usa method 4 y timeout corto', async () => {
  const calls = []
  const encode = async (input, settings) => {
    calls.push({ ...settings })
    return { sticker: { length: settings.quality === 18 ? 500_000 : 620_000 } }
  }

  const fit = await fitWebpLong(
    'video.mp4',
    14,
    0,
    950 * 1024,
    [224, 192],
    8,
    [10, 8],
    encode,
  )

  assert.equal(calls.length, 2, 'debe intentar una mejora de nitidez')
  assert.equal(calls[1].compressionLevel, WEBP_COMPRESSION_LEVEL)
  assert.equal(calls[1].timeout, SEARCH_ENCODE_TIMEOUT_MS)
  assert.equal(fit.quality, 28)
  assert.equal(fit.fps, 10, 'los FPS no cambian')
})

test('video casi estatico largo: fotograma HD y presupuesto de audio estatico', () => {
  const plan = almostStaticPlan(481.97)

  // Un solo fotograma a 512px/calidad 80 en vez del video a 192px.
  assert.equal(plan.frame.size, 512)
  assert.equal(plan.frame.quality, 80)
  // El audio usa el presupuesto completo del sticker estatico (~950 KB),
  // no el 25% (~220 KB) que se reserva cuando compite con el video.
  assert.equal(plan.audioBudget, 950_000)
  // Nunca por debajo de 20 kbps para que no suene robotico.
  assert.ok(plan.audioMinKbps >= 20)
  // 8 minutos no caben: se conservan varios minutos (4-5+) en buena calidad.
  assert.ok(plan.seconds >= 240)
  assert.ok(plan.seconds < 481.97)
})

test('video casi estatico corto: conserva toda la duracion', () => {
  assert.equal(almostStaticPlan(30).seconds, 30)
})

test('sound sticker: el audio sobrevive encode/decode (campo 134)', () => {
  const bytes = proto.Message.encode(SOUND_STICKER).finish()
  const decoded = proto.Message.decode(bytes)

  assert.equal(decoded.stickerMessage?.url, SOUND_STICKER.stickerMessage.url)
  assert.equal(decoded.stickerMessage?.mimetype, 'image/webp')
  assert.equal(decoded.stickerMessage?.isAnimated, true)
  assert.ok(decoded.stickerMessage?.audioMessage, 'el AudioMessage debe recuperarse')
  assert.equal(decoded.stickerMessage.audioMessage.url, SOUND_STICKER.stickerMessage.audioMessage.url)
  assert.equal(decoded.stickerMessage.audioMessage.mimetype, 'audio/ogg; codecs=opus')
  assert.equal(decoded.stickerMessage.audioMessage.seconds, 7)
})

test('sound sticker citado: la cita tambien conserva el audio del sticker', () => {
  const reply = {
    extendedTextMessage: {
      text: '.mp3',
      contextInfo: {
        stanzaId: 'citado',
        participant: '333333333333@s.whatsapp.net',
        quotedMessage: SOUND_STICKER,
      },
    },
  }

  const decoded = proto.Message.decode(proto.Message.encode(reply).finish())
  const quoted = decoded.extendedTextMessage?.contextInfo?.quotedMessage

  assert.ok(quoted?.stickerMessage, 'el sticker citado debe existir')
  assert.equal(quoted.stickerMessage.audioMessage?.url, SOUND_STICKER.stickerMessage.audioMessage.url)
  assert.equal(quoted.stickerMessage.audioMessage?.seconds, 7)
})

test('sticker normal: sigue decodificando igual y sin audio inventado', () => {
  const plain = { stickerMessage: { url: 'https://mmg.whatsapp.net/plain', mimetype: 'image/webp' } }
  const decoded = proto.Message.decode(proto.Message.encode(plain).finish())

  assert.equal(decoded.stickerMessage?.url, plain.stickerMessage.url)
  assert.equal(decoded.stickerMessage?.audioMessage ?? null, null)
  assert.equal(soundStickerAudioBytes(proto.Message.encode(plain).finish()), null)
})

test('sendSoundSticker: el sticker simple conserva la cita', async () => {
  const sent = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options })
      return { key: { id: 'enviado-1' } }
    },
  }
  const quoted = {
    key: { remoteJid: 'grupo@g.us', id: 'mensaje-1', participant: '222222222222@s.whatsapp.net' },
    message: { conversation: '.ss' },
  }

  await sendSoundSticker(sock, 'grupo@g.us', { sticker: Buffer.from('webp') }, { quoted })

  assert.equal(sent.length, 1)
  assert.equal(sent[0].options?.quoted, quoted)
  assert.equal(sent[0].jid, 'grupo@g.us')
})

test('probe lee los fps del video para que .ss no falle', async () => {
  const { probe } = await import('../utils/sound/media.js')
  const fakeFfprobe = async () => ({
    stdout: JSON.stringify({
      format: { duration: '3.5' },
      streams: [{ codec_type: 'video', avg_frame_rate: '30/1' }],
    }),
  })

  const info = await probe('video.mp4', fakeFfprobe)

  assert.equal(info.duration, 3.5)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, false)
  assert.equal(info.fps, 30)
})
