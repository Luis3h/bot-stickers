import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSongPlayerCard,
  deliverSongBundle,
  songDeliveryText,
} from '../commands/yt.js'

const SONG = {
  title: 'Bomba en Navidad',
  artist: 'Bobby Cruz, Richie Ray',
  album: 'Feliz Navidad',
  duration: 307,
}

function bytes(text) {
  return Buffer.from(text, 'latin1')
}

test('el reproductor respeta el diseño Hi-Fi Dark', () => {
  const card = buildSongPlayerCard(SONG)

  assert.equal(
    card,
    [
      '┃ *PIXELBOT MUSIC*  •  `HQ AUDIO`',
      '┃ ─────────────────────',
      '┃ *Bomba en Navidad*',
      '┃ _Bobby Cruz, Richie Ray_',
      '┃',
      '┃ `0:00 ████░░░░ 5:07`',
      '┃ `      |<<    ||    >>|      `',
    ].join('\n'),
  )
})

// Ancho "peor caso": los bloques y el borde pueden renderizarse a doble ancho
// en fuentes de Android. La linea de progreso no debe superar a la de
// controles, que ya se ve bien en un celular de 720 px.
function worstCaseWidth(text) {
  let width = 0
  for (const char of text) width += /[\u2500-\u259F]/.test(char) ? 2 : 1
  return width
}

test('la linea de progreso no es mas ancha que la de controles (celular 720 px)', () => {
  const lines = buildSongPlayerCard(SONG).split('\n')
  const progress = lines.find((line) => line.includes('0:00'))
  const controls = lines.find((line) => line.includes('|<<'))

  assert.ok(
    worstCaseWidth(progress) <= worstCaseWidth(controls),
    `progreso ${worstCaseWidth(progress)} > controles ${worstCaseWidth(controls)}`,
  )
})

test('el reproductor no usa emojis ni cuadros cerrados', () => {
  const card = buildSongPlayerCard(SONG)
  const lines = card.split('\n')

  assert.ok(!/\p{Extended_Pictographic}/u.test(card), 'sin emojis')
  assert.ok(!/[╔╗╚╝═║]/.test(card), 'sin cuadros cerrados')
  assert.ok(lines.every((line) => line.startsWith('┃')), 'la linea vertical abre cada linea')
  assert.ok(
    lines.every((line) => line === '┃' || !line.endsWith('┃')),
    'abierta a la derecha (salvo la linea separadora)',
  )
})

test('el artista largo se recorta a 38 caracteres con ...', () => {
  const longArtist = 'Un artista con un nombre larguisimo que no cabe en la tarjeta'
  const line = buildSongPlayerCard({ title: 'X', artist: longArtist }).split('\n')[3]
  const shown = line.replace(/^┃ _/, '').replace(/_$/, '')

  assert.ok(shown.length <= 38, `quedo en ${shown.length}`)
  assert.ok(shown.endsWith('...'))
  assert.ok(shown.startsWith('Un artista con'))
})

test('un artista de exactamente 38 caracteres no se recorta', () => {
  const exact = 'a'.repeat(38)

  assert.equal(buildSongPlayerCard({ title: 'X', artist: exact }).split('\n')[3], `┃ _${exact}_`)
})

test('sin duracion se omite en la barra', () => {
  const lines = buildSongPlayerCard({ title: 'Sola', artist: 'Alguien' }).split('\n')

  assert.equal(lines[5], '┃ `0:00 ████░░░░`')
  assert.ok(!lines.join('\n').includes('undefined'))
})

test('sin artista se omite la linea del artista', () => {
  const lines = buildSongPlayerCard({ title: 'Sola', duration: 61 }).split('\n')

  assert.equal(lines[2], '┃ *Sola*')
  assert.equal(lines[3], '┃')
  assert.equal(lines[4], '┃ `0:00 ████░░░░ 1:01`')
})

test('una duracion invalida no se inventa', () => {
  for (const duration of [0, -5, null, undefined, NaN]) {
    const lines = buildSongPlayerCard({ title: 'X', duration }).split('\n')
    const progress = lines.find((line) => line.startsWith('┃ `0:00'))
    assert.equal(progress, '┃ `0:00 ████░░░░`')
  }
})

test('la tarjeta cita la peticion original y el audio cita la tarjeta', async () => {
  const sent = []
  const audio = bytes('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000')
  const requestQuote = { key: { id: 'pedido-1' }, message: { conversation: '.yt Bomba en Navidad' } }

  const result = await deliverSongBundle({
    send: async (content, options) => {
      const message = content.text
        ? { key: { id: 'tarjeta-1' }, message: { conversation: content.text } }
        : { key: { id: 'audio-1' }, message: { audioMessage: {} } }
      sent.push({ content, options, message })
      return message
    },
    audio,
    song: SONG,
    options: { quoted: requestQuote },
    buildCard: () => 'TARJETA',
  })

  assert.equal(result.outcome, 'audio')
  assert.equal(result.cardSent, true)
  assert.equal(sent.length, 2)

  assert.equal(sent[0].content.text, 'TARJETA')
  assert.equal(sent[0].options.quoted, requestQuote, 'la tarjeta cita la peticion original')

  assert.equal(sent[1].content.audio, audio)
  assert.equal(sent[1].options.quoted.key.id, 'tarjeta-1', 'el audio cita la tarjeta recien enviada')
})

test('por defecto la tarjeta enviada es el reproductor de la cancion', async () => {
  const sent = []

  await deliverSongBundle({
    send: async (content, options) => {
      sent.push({ content, options })
      return { key: { id: `msg-${sent.length}` }, message: {} }
    },
    audio: bytes('ID3'),
    song: SONG,
  })

  assert.equal(sent[0].content.text, buildSongPlayerCard(SONG))
})

test('si la tarjeta no se puede construir, el audio sale como siempre', async () => {
  const sent = []
  const requestQuote = { key: { id: 'pedido-1' }, message: { conversation: '.yt Otra' } }

  const result = await deliverSongBundle({
    send: async (content, options) => {
      const message = { key: { id: `msg-${sent.length}` }, message: {} }
      sent.push({ content, options, message })
      return message
    },
    audio: bytes('ID3'),
    song: SONG,
    options: { quoted: requestQuote },
    buildCard: () => null,
  })

  assert.equal(result.outcome, 'audio')
  assert.equal(result.cardSent, false)
  assert.equal(sent.length, 1)
  assert.ok(sent[0].content.audio)
  assert.equal(sent[0].options.quoted, requestQuote)
})

test('si construir la tarjeta lanza un error, se ignora y el audio sale igual', async () => {
  const sent = []

  const result = await deliverSongBundle({
    send: async (content, options) => {
      sent.push({ content, options })
      return { key: { id: 'audio-1' }, message: {} }
    },
    audio: bytes('ID3'),
    song: SONG,
    buildCard: () => {
      throw new Error('boom')
    },
  })

  assert.equal(result.outcome, 'audio')
  assert.equal(result.cardSent, false)
  assert.equal(sent.length, 1)
})

test('si la tarjeta no se puede enviar, el audio sale citando la peticion', async () => {
  const sent = []
  const requestQuote = { key: { id: 'pedido-1' }, message: { conversation: '.yt Otra' } }

  const result = await deliverSongBundle({
    send: async (content, options) => {
      if (content.text) throw new Error('WhatsApp no dejo la tarjeta')
      sent.push({ content, options })
      return { key: { id: 'audio-1' }, message: {} }
    },
    audio: bytes('ID3'),
    song: SONG,
    options: { quoted: requestQuote },
    buildCard: () => 'TARJETA',
  })

  assert.equal(result.outcome, 'audio')
  assert.equal(result.cardSent, false)
  assert.equal(sent.length, 1)
  assert.ok(sent[0].content.audio)
  assert.equal(sent[0].options.quoted, requestQuote)
})

test('si el audio falla, el archivo tambien cita la tarjeta', async () => {
  const sent = []
  const requestQuote = { key: { id: 'pedido-1' }, message: { conversation: '.yt Otra' } }

  const result = await deliverSongBundle({
    send: async (content, options) => {
      sent.push({ content, options })
      if (content.audio) throw new Error('audio rechazado')
      if (content.text) return { key: { id: 'tarjeta-1' }, message: { conversation: content.text } }
      return { key: { id: 'documento-1' }, message: { documentMessage: {} } }
    },
    audio: bytes('ID3'),
    song: SONG,
    options: { quoted: requestQuote },
    buildCard: () => 'TARJETA',
  })

  assert.equal(result.outcome, 'document')
  assert.equal(result.cardSent, true)
  const document = sent.find((item) => item.content.document)
  assert.ok(document)
  assert.equal(document.options.quoted.key.id, 'tarjeta-1')
})

test('el texto de entrega no anuncia el audio cuando no salio', async () => {
  const result = await deliverSongBundle({
    send: async () => {
      throw new Error('WhatsApp no dejo enviar')
    },
    audio: bytes('ID3'),
    song: SONG,
  })

  assert.equal(result.outcome, 'failed')
  assert.notEqual(songDeliveryText(result.outcome), '✅ Listo, ahí va el audio.')
})
