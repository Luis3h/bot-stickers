import test from 'node:test'
import assert from 'node:assert/strict'
import { audioFileName, missingAudioStream } from '../utils/mp3.js'
import { clearMediaMessageStore, rememberMediaMessage } from '../utils/message-store.js'
import mp3Command, {
  extractEmbeddedStickerAudio,
  findEmbeddedStickerAudio,
  isMp3MediaMessage,
  mp3ErrorMessage,
  resolveMp3Media,
  stickerAudioTarget,
  takePendingMp3,
} from '../commands/mp3.js'
import { resolveExtractableMedia } from '../utils/media.js'

function quotingMessage(quotedMessage, text = '.mp3') {
  return {
    extendedTextMessage: {
      text,
      contextInfo: { stanzaId: 'citado', participant: '333333333333@s.whatsapp.net', quotedMessage },
    },
  }
}

// WebP RIFF valido: RIFF + tamano + WEBP y chunks [FourCC][uint32LE][payload].
function buildWebp(chunks) {
  const parts = []

  for (const { fourCC, payload } of chunks) {
    const header = Buffer.alloc(8)
    header.write(fourCC, 0, 'ascii')
    header.writeUInt32LE(payload.length, 4)
    parts.push(header, payload)
    if (payload.length % 2) parts.push(Buffer.from([0]))
  }

  const body = Buffer.concat([Buffer.from('WEBP'), ...parts])
  const header = Buffer.alloc(8)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(body.length, 4)
  return Buffer.concat([header, body])
}

// Pagina Ogg minima y valida, con el flag EOS para que el extractor sepa donde termina.
function oggPage(payload = Buffer.from('opus-data')) {
  const header = Buffer.alloc(28)
  header.write('OggS', 0, 'ascii')
  header[5] = 0x04
  header[26] = 1
  header[27] = payload.length
  return Buffer.concat([header, payload])
}

// Frames MPEG1 Layer III de 128 kbps / 44.1 kHz: 417 bytes cada uno.
function mp3Frames(count = 2) {
  const frameSize = 417
  const buffer = Buffer.alloc(frameSize * count)

  for (let index = 0; index < count; index += 1) {
    const offset = index * frameSize
    buffer[offset] = 0xff
    buffer[offset + 1] = 0xfb
    buffer[offset + 2] = 0x90
    buffer[offset + 3] = 0x00
  }

  return buffer
}

test('audioFileName: nombre saneado y descargable', () => {
  assert.equal(audioFileName('mi rola'), 'mi_rola.mp3')
  assert.equal(audioFileName('  Mi Rolá!!  '), 'Mi_Rola.mp3')
  assert.equal(audioFileName('cancion.mp3'), 'cancion.mp3')
  assert.equal(audioFileName('a/b:c*d?'), 'a_b_c_d.mp3')
})

test('audioFileName: sin nombre o vacío usa el nombre por defecto', () => {
  assert.equal(audioFileName(''), 'audio-pixelbot.mp3')
  assert.equal(audioFileName('   '), 'audio-pixelbot.mp3')
  assert.equal(audioFileName('.mp3'), 'audio-pixelbot.mp3')
  assert.equal(audioFileName(null), 'audio-pixelbot.mp3')
  assert.equal(audioFileName(undefined), 'audio-pixelbot.mp3')
})

test('audioFileName: nombres largos se recortan y nunca pierden la extensión', () => {
  const name = audioFileName('x'.repeat(300))
  assert.ok(name.endsWith('.mp3'))
  assert.ok(name.length <= 64, `nombre demasiado largo: ${name.length}`)
})

test('missingAudioStream: reconoce el error de FFmpeg cuando no hay pista de audio', () => {
  assert.equal(missingAudioStream('Output file #0 does not contain any stream'), true)
  assert.equal(missingAudioStream("Stream map '0:a' matches no streams."), true)
  assert.equal(missingAudioStream('No audio stream found in the input'), true)
  assert.equal(missingAudioStream('Could not find an audio stream'), true)
  // Un error distinto no se confunde con "sin audio".
  assert.equal(missingAudioStream('Invalid data found when processing input'), false)
  assert.equal(missingAudioStream(''), false)
  assert.equal(missingAudioStream(undefined), false)
})

test('mp3ErrorMessage: archivo sin pista de audio responde claro, sin inventar', () => {
  const message = mp3ErrorMessage({ code: 'NO_AUDIO' })
  assert.match(message, /no tiene pista de audio/i)
  assert.match(message, /sticker/i)

  assert.match(mp3ErrorMessage({ code: 'SPAWN_FAILED' }), /FFmpeg/i)
  assert.match(mp3ErrorMessage({ code: 'EMPTY_OUTPUT' }), /vac[ií]o/i)
  assert.match(mp3ErrorMessage({ code: 'TIMEOUT' }), /tard[oó]/i)
  assert.match(mp3ErrorMessage(new Error('otra cosa')), /No pude extraer el audio/)
})

test('resolveExtractableMedia: acepta video, audio y sticker directo', () => {
  for (const [kind, media] of [
    ['video', { videoMessage: { mimetype: 'video/mp4' } }],
    ['audio', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } }],
    ['sticker', { stickerMessage: { mimetype: 'image/webp', isAnimated: true } }],
  ]) {
    const resolved = resolveExtractableMedia(media)
    assert.equal(resolved?.kind, kind, kind)
    assert.equal(resolved?.source, 'direct')
  }
})

test('resolveExtractableMedia: acepta media citado, incluido un sticker', () => {
  const video = resolveExtractableMedia(quotingMessage({ videoMessage: { mimetype: 'video/mp4' } }))
  assert.equal(video?.kind, 'video')
  assert.equal(video?.source, 'quoted')

  const sticker = resolveExtractableMedia(quotingMessage({ stickerMessage: { mimetype: 'image/webp' } }))
  assert.equal(sticker?.kind, 'sticker')
  assert.equal(sticker?.source, 'quoted')
})

test('resolveExtractableMedia: una imagen no sirve para extraer audio', () => {
  assert.equal(resolveExtractableMedia({ imageMessage: { mimetype: 'image/jpeg' } }), null)
  assert.equal(resolveExtractableMedia(quotingMessage({ imageMessage: { mimetype: 'image/jpeg' } })), null)
  assert.equal(resolveExtractableMedia({ conversation: 'hola' }), null)
  assert.equal(resolveExtractableMedia(null), null)
})

test('stickerAudioTarget: descarga el audio embebido del sticker con sonido', () => {
  const audio = { url: 'https://mmg.whatsapp.net/audio', mimetype: 'audio/ogg; codecs=opus', seconds: 3 }
  const quoted = quotingMessage({
    stickerMessage: { url: 'https://mmg.whatsapp.net/sticker', mimetype: 'image/webp', audioMessage: audio },
  })

  const media = resolveExtractableMedia(quoted)
  assert.equal(media?.kind, 'sticker')

  const target = stickerAudioTarget(media)
  assert.ok(target, 'debe apuntar al audio del sticker')
  assert.equal(target.message.audioMessage, audio)
  assert.equal(target.message.stickerMessage, undefined)
})

test('stickerAudioTarget: un sticker mudo no tiene audio que descargar', () => {
  clearMediaMessageStore()
  const quoted = quotingMessage({ stickerMessage: { url: 'https://mmg.whatsapp.net/sticker', mimetype: 'image/webp' } })
  const media = resolveExtractableMedia(quoted)

  assert.equal(media?.kind, 'sticker')
  assert.equal(stickerAudioTarget(media), null)
  assert.equal(stickerAudioTarget(resolveExtractableMedia({ videoMessage: { mimetype: 'video/mp4' } })), null)
})

test('resolveMp3Media: usa el mensaje original por stanzaId aunque la cita venga recortada', () => {
  clearMediaMessageStore()

  const audio = {
    url: 'https://mmg.whatsapp.net/audio',
    mimetype: 'audio/ogg; codecs=opus',
    seconds: 4,
  }
  rememberMediaMessage({
    key: {
      remoteJid: 'grupo@g.us',
      id: 'MSG_ORIG_1',
      participant: '333333333333@s.whatsapp.net',
    },
    message: {
      stickerMessage: {
        url: 'https://mmg.whatsapp.net/sticker',
        mimetype: 'image/webp',
        isAnimated: true,
        audioMessage: audio,
      },
    },
  })

  const quoted = quotingMessage({
    stickerMessage: { url: 'https://mmg.whatsapp.net/sticker', mimetype: 'image/webp', isAnimated: true },
  })
  quoted.key = { remoteJid: 'grupo@g.us', id: 'cita-msg', participant: '333333333333@s.whatsapp.net' }
  quoted.extendedTextMessage.contextInfo.stanzaId = 'MSG_ORIG_1'

  const media = resolveMp3Media(quoted)
  assert.equal(media?.kind, 'sticker')
  assert.equal(stickerAudioTarget(media)?.message?.audioMessage, audio)

  clearMediaMessageStore()
})

test('extractEmbeddedStickerAudio: recupera un Ogg incrustado en el chunk EXIF', () => {
  const ogg = oggPage()
  const webp = buildWebp([
    { fourCC: 'VP8X', payload: Buffer.alloc(10) },
    {
      fourCC: 'EXIF',
      payload: Buffer.concat([Buffer.from('meta'), ogg, Buffer.from('cola')]),
    },
  ])

  const track = extractEmbeddedStickerAudio(webp)

  assert.ok(track, 'debe encontrar el audio')
  assert.equal(track.format, 'ogg')
  assert.deepEqual(track.bytes, ogg, 'debe cortar donde termina la pagina Ogg')
})

test('extractEmbeddedStickerAudio: tambien busca Base64 en XMP', () => {
  const ogg = oggPage(Buffer.from('otro-opus'))
  const webp = buildWebp([
    {
      fourCC: 'XMP ',
      payload: Buffer.from(`<xmp>data:audio/ogg;base64,${ogg.toString('base64')}</xmp>`),
    },
  ])

  const track = extractEmbeddedStickerAudio(webp)

  assert.ok(track)
  assert.equal(track.format, 'ogg')
  assert.deepEqual(track.bytes, ogg)
})

test('extractEmbeddedStickerAudio: encuentra audio anexado despues del RIFF', () => {
  const ogg = oggPage(Buffer.from('anexado'))
  const webp = Buffer.concat([
    buildWebp([{ fourCC: 'VP8 ', payload: Buffer.from('imagen') }]),
    ogg,
  ])

  const track = extractEmbeddedStickerAudio(webp)

  assert.ok(track)
  assert.equal(track.format, 'ogg')
  assert.deepEqual(track.bytes, ogg)
})

test('extractEmbeddedStickerAudio: detecta un MP3 con cabecera ID3', () => {
  const frames = mp3Frames()
  const mp3 = Buffer.concat([
    Buffer.from('ID3'),
    Buffer.from([4, 0, 0, 0, 0, 0, 0]),
    frames,
  ])
  const webp = buildWebp([{ fourCC: 'EXIF', payload: mp3 }])

  const track = extractEmbeddedStickerAudio(webp)

  assert.ok(track)
  assert.equal(track.format, 'mp3')
  assert.deepEqual(track.bytes, mp3)
})

test('extractEmbeddedStickerAudio: ignora un falso frame MP3 en VP8 y sigue hasta el Ogg', () => {
  const ogg = oggPage(Buffer.from('ogg-real'))
  const webp = buildWebp([
    {
      fourCC: 'VP8 ',
      payload: Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(500)]),
    },
    {
      fourCC: 'TEST',
      payload: Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(500)]),
    },
    { fourCC: 'EXIF', payload: ogg },
  ])

  const tracks = findEmbeddedStickerAudio(webp)

  assert.equal(tracks.length, 1)
  assert.equal(tracks[0].format, 'ogg')
  assert.deepEqual(tracks[0].bytes, ogg)
})

test('extractEmbeddedStickerAudio: un WebP sin audio devuelve null', () => {
  const webp = buildWebp([{ fourCC: 'VP8 ', payload: Buffer.from('solo imagen') }])

  assert.equal(extractEmbeddedStickerAudio(webp), null)
  assert.deepEqual(findEmbeddedStickerAudio(webp), [])
})

test('flujo pendiente: .mp3 sin cita arma la espera y el sticker siguiente la consume', async () => {
  const key = {
    remoteJid: `grupo-pendiente-${Date.now()}@g.us`,
    participant: '333333333333@s.whatsapp.net',
  }
  const replies = []
  const first = {
    key: { ...key, id: 'pendiente-1' },
    message: { extendedTextMessage: { text: '.mp3 mi_audio' } },
  }

  await mp3Command.run({
    message: first,
    argsText: 'mi_audio',
    reply: async (text) => replies.push(text),
    send: async () => {},
  })

  assert.match(replies[0], /45 segundos/i)

  const audio = {
    url: 'https://mmg.whatsapp.net/audio',
    mimetype: 'audio/ogg; codecs=opus',
    seconds: 2,
  }
  const second = {
    key: { ...key, id: 'pendiente-2' },
    message: {
      stickerMessage: {
        url: 'https://mmg.whatsapp.net/sticker',
        mimetype: 'image/webp',
        audioMessage: audio,
      },
    },
  }

  assert.equal(isMp3MediaMessage(second.message), true)

  const pending = takePendingMp3(second)
  assert.equal(pending?.fileName, 'mi_audio')
  assert.equal(takePendingMp3(second), null, 'la espera se consume una sola vez')

  const target = stickerAudioTarget(resolveExtractableMedia(second.message))
  assert.equal(target?.message?.audioMessage, audio)
})
