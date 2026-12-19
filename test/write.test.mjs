import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import config from '../config.js'
import writeCommand, {
  WRITE_HELP_TEXT,
  buildAnimatedSticker,
  buildBratSvg,
  fitText,
  loadFont,
  measure,
  parseWriteArgs,
  pickUsableFont,
  renderBratPng,
  stylizeText,
  xmlEscape,
} from '../commands/write.js'
import { createStickerMedia } from '../utils/stickers.js'
import { renderEmojis, twemojiCodePoint } from '../utils/emoji.js'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-write-test-'))

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const hasFont = fs.existsSync(config.write.fontFile)
const fontSkip = hasFont ? false : `no está la fuente ${config.write.fontFile}`
const hasEmojiFont = fs.existsSync(config.write.emojiFontFile)
const emojiSkip = hasEmojiFont ? false : `no está la fuente ${config.write.emojiFontFile}`

// En pruebas no se descarga Twemoji: se fuerza el fallback local del sistema.
async function withoutNetwork(callback) {
  const original = globalThis.fetch
  globalThis.fetch = async () => {
    throw new Error('sin red en pruebas')
  }

  try {
    return await callback()
  } finally {
    globalThis.fetch = original
  }
}

function textXs(svg) {
  return [...svg.matchAll(/<text x="([\d.]+)"/g)].map((match) => Number(match[1]))
}

const ffmpeg = spawnSync(config.ffmpegPath || 'ffmpeg', ['-version'], { stdio: 'ignore' })
const ffmpegSkip = ffmpeg.status === 0 ? false : 'ffmpeg no está disponible'

test('parseWriteArgs: sin argumentos o con ayuda muestra el menú', () => {
  for (const input of ['', '   ', '--help', 'ayuda', '--ayuda', 'help']) {
    assert.equal(parseWriteArgs(input).help, true, `entrada: ${JSON.stringify(input)}`)
  }
})

test('parseWriteArgs: números del 1 al 6', () => {
  const expected = { 1: 'blanco', 2: 'verde', 3: 'remix', 4: 'tachado', 5: 'sweat', 6: 'colores' }

  for (const [number, style] of Object.entries(expected)) {
    const parsed = parseWriteArgs(`${number} hola mundo`)
    assert.equal(parsed.help, false)
    assert.equal(parsed.style, style)
    assert.equal(parsed.text, 'hola mundo')
    assert.equal(parsed.explicitStyle, true)
  }
})

test('parseWriteArgs: alias con y sin --', () => {
  const cases = [
    ['blanco', 'blanco'],
    ['white', 'blanco'],
    ['--1', 'blanco'],
    ['verde', 'verde'],
    ['brat', 'verde'],
    ['--2', 'verde'],
    ['remix', 'remix'],
    ['espejo', 'remix'],
    ['--3', 'remix'],
    ['tachado', 'tachado'],
    ['garabato', 'tachado'],
    ['--4', 'tachado'],
    ['sweat', 'sweat'],
    ['--5', 'sweat'],
    ['colores', 'colores'],
    ['animado', 'colores'],
    ['gif', 'colores'],
    ['--6', 'colores'],
  ]

  for (const [alias, style] of cases) {
    const parsed = parseWriteArgs(`${alias} texto`)
    assert.equal(parsed.style, style, `alias: ${alias}`)
    assert.equal(parsed.text, 'texto', `alias: ${alias}`)
  }
})

test('parseWriteArgs: los alias no distinguen mayúsculas', () => {
  assert.equal(parseWriteArgs('--VERDE hola').style, 'verde')
  assert.equal(parseWriteArgs('Gif hola').style, 'colores')
})

test('parseWriteArgs: sin número usa el estilo 1 y conserva el texto', () => {
  const parsed = parseWriteArgs('hola mundo')
  assert.equal(parsed.help, false)
  assert.equal(parsed.style, 'blanco')
  assert.equal(parsed.text, 'hola mundo')
  assert.equal(parsed.explicitStyle, false)
})

test('parseWriteArgs: solo estilo deja el texto vacío para pedirlo', () => {
  const parsed = parseWriteArgs('2')
  assert.equal(parsed.help, false)
  assert.equal(parsed.style, 'verde')
  assert.equal(parsed.text, '')
  assert.equal(parsed.explicitStyle, true)
})

test('parseWriteArgs: un número fuera de rango es texto normal', () => {
  const parsed = parseWriteArgs('9 hola')
  assert.equal(parsed.style, 'blanco')
  assert.equal(parsed.text, '9 hola')
  assert.equal(parsed.explicitStyle, false)
})

test('el menú de .write incluye los seis estilos y sus ejemplos', () => {
  for (const label of ['Blanco', 'Verde', 'Remix', 'Tachado', 'Sweat', 'Colores']) {
    assert.match(WRITE_HELP_TEXT, new RegExp(label))
  }
  assert.match(WRITE_HELP_TEXT, /INSTRUCCIONES \.WRITE/)
  assert.match(WRITE_HELP_TEXT, /\.write 2 Sigan el canal de PixelBot/)
  assert.match(WRITE_HELP_TEXT, /\.write 6 hola/)
  assert.match(WRITE_HELP_TEXT, /Sin número sale el estilo 1/)
})

test('.write sin argumentos responde con el menú y .write 2 sin texto lo pide', async () => {
  const replies = []
  const ctx = {
    argsText: '',
    message: { message: {} },
    reply: async (text) => {
      replies.push(String(text || ''))
    },
  }

  await writeCommand.run(ctx)
  assert.deepEqual(replies, [WRITE_HELP_TEXT])

  replies.length = 0
  ctx.argsText = '2'
  await writeCommand.run(ctx)
  assert.equal(replies.length, 1)
  assert.match(replies[0], /Escribe el texto después del estilo verde/)
})

test('xmlEscape escapa los caracteres especiales de XML', () => {
  assert.equal(xmlEscape(`&<>"'`), '&amp;&lt;&gt;&quot;&apos;')
  assert.equal(xmlEscape('hola & mundo <3'), 'hola &amp; mundo &lt;3')
})

test('stylizeText respeta mayúsculas y minúsculas', () => {
  assert.equal(stylizeText('Hola Mundo'), 'Hola Mundo')
  assert.equal(stylizeText('pico 😂'), 'pico 😂')
})

test('pickUsableFont salta una fuente que opentype.js no puede medir', () => {
  const calls = []
  const result = pickUsableFont(['sistema.ttf', 'reserva.ttf'], {
    read: (file) => Buffer.from(file),
    parse: (buffer) => ({ name: Buffer.from(buffer).toString('utf8') }),
    probe: (font) => {
      calls.push(font.name)
      if (font.name === 'sistema.ttf') throw new Error('substitutionType : 62 lookupType: 6')
    },
  })
  assert.deepEqual(calls, ['sistema.ttf', 'reserva.ttf'])
  assert.equal(result.file, 'reserva.ttf')
  assert.equal(result.font.name, 'reserva.ttf')
})

test('pickUsableFont salta archivos ilegibles y devuelve null si ninguna sirve', () => {
  const result = pickUsableFont(['rota.ttf', 'incompatible.ttf'], {
    read: (file) => {
      if (file === 'rota.ttf') throw new Error('ENOENT')
      return Buffer.from(file)
    },
    parse: (buffer) => ({ name: buffer.toString('utf8') }),
    probe: () => {
      throw new Error('boom')
    },
  })
  assert.equal(result, null)
})

test('buildBratSvg incrusta la fuente resuelta para no depender del sistema', { skip: fontSkip }, () => {
  const font = loadFont()
  const layout = fitText(font, ['hola'])
  const svg = buildBratSvg(font, layout, new Map(), { style: 'blanco' })
  assert.match(svg, /@font-face\{font-family:'PixelBotWrite'/)
  assert.match(svg, /src:url\(data:font\/ttf;base64,[A-Za-z0-9+/=]+\)/)
  assert.match(svg, /font-family="PixelBotWrite, Arial, Helvetica, Liberation Sans, sans-serif"/)
})

test('buildBratSvg: colores, espejo y garabato', { skip: fontSkip }, () => {  const font = loadFont()
  const layout = fitText(font, ['hola mundo'])
  assert.ok(layout)

  const white = buildBratSvg(font, layout, new Map(), { style: 'blanco' })
  assert.match(white, /fill="#FFFFFF"/)
  assert.match(white, /fill="#000000"/)
  assert.match(white, /font-family="PixelBotWrite, Arial, Helvetica, Liberation Sans, sans-serif"/)
  assert.match(white, /font-weight="500"/)
  assert.doesNotMatch(white, /scale\(0\.76, 1\)/)
  assert.doesNotMatch(white, /feGaussianBlur/)
  assert.doesNotMatch(white, /scale\(1 1\.15\)/)

  const green = buildBratSvg(font, layout, new Map(), { style: 'verde' })
  assert.match(green, /fill="#8ACE00"/)

  const remix = buildBratSvg(font, layout, new Map(), { style: 'remix' })
  assert.match(remix, /transform="translate\(512, 0\) scale\(-1, 1\)"/)

  const scribble = buildBratSvg(font, layout, new Map(), { style: 'tachado' })
  assert.match(scribble, /stroke-linecap="round"/)
  assert.match(scribble, /stroke-width="(?:10|12|14)"/)
  assert.ok((scribble.match(/<path /g) || []).length >= 3)

  const sweat = buildBratSvg(font, layout, new Map(), { style: 'sweat' })
  assert.match(sweat, /fill="#0095F6"/)
  assert.match(sweat, /fill="#FF1E1E"/)
})

test('fitText agranda palabras cortas y reduce párrafos largos', { skip: fontSkip }, () => {
  const font = loadFont()
  const short = fitText(font, ['pico'])
  const long = fitText(font, ['esta es una frase bastante larga para el sticker de prueba'])

  assert.ok(short)
  assert.ok(long)
  assert.ok(short.size >= 150, `palabra corta: ${short.size}px`)
  assert.ok(short.size <= 210, `palabra corta: ${short.size}px`)
  assert.ok(long.size < short.size, `párrafo: ${long.size}px vs corta: ${short.size}px`)
  assert.equal(short.lines.length, 1)
  assert.ok(long.lines.length > 1)
})

test('buildBratSvg centra la línea única y la última línea', { skip: fontSkip }, () => {
  const font = loadFont()

  const single = fitText(font, ['pico'])
  assert.ok(single)
  const singleXs = textXs(buildBratSvg(font, single, new Map(), { style: 'blanco' }))
  const singleWidth = measure(font, 'pico', single.size)

  assert.equal(singleXs.length, 1)
  assert.ok(Math.abs(singleXs[0] - (512 - singleWidth) / 2) < 0.02)
  assert.ok(Math.abs(singleXs[0] + singleWidth / 2 - 256) < 0.02)
  assert.notEqual(singleXs[0], 46)

  const multi = fitText(font, ['hola mundo'])
  assert.ok(multi)
  const multiXs = textXs(buildBratSvg(font, multi, new Map(), { style: 'blanco' }))

  assert.equal(multiXs.length, multi.lines.length)
  multi.lines.forEach((line, index) => {
    const width = measure(font, line.text, multi.size)
    assert.ok(Math.abs(multiXs[index] - (512 - width) / 2) < 0.02, `línea ${index} mal centrada`)
    assert.ok(Math.abs(multiXs[index] + width / 2 - 256) < 0.02, `línea ${index} fuera del centro`)
  })
})

test('buildBratSvg inserta los emojis como imágenes PNG', { skip: fontSkip }, () => {
  const font = loadFont()
  const layout = fitText(font, ['hola 😂'])
  assert.ok(layout)

  const svg = buildBratSvg(font, layout, new Map([['😂', Buffer.from('png')]]), { style: 'blanco' })
  assert.match(svg, /<image [^>]*href="data:image\/png;base64,cG5n"/)
  assert.doesNotMatch(svg, />😂</)
})

test('renderEmojis conserva los colores del emoji', { skip: fontSkip || emojiSkip }, async () => {
  const map = await renderEmojis(['😂'], {
    font: config.write.emojiFont,
    fontFile: config.write.emojiFontFile,
    fetchImpl: async () => {
      throw new Error('sin red en pruebas')
    },
  })
  const png = map.get('😂')
  assert.ok(png?.length)

  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let colored = 0

  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
    if (a > 16 && Math.max(r, g, b) - Math.min(r, g, b) > 24) colored += 1
  }

  assert.ok(colored > 100, `píxeles coloreados: ${colored}`)
})

test('Twemoji: codepoint correcto y caché de descargas', async () => {
  assert.equal(twemojiCodePoint('❤️'), '2764')
  assert.equal(twemojiCodePoint('👨‍👩‍👧‍👦'), '1f468-200d-1f469-200d-1f467-200d-1f466')

  const calls = []
  const png = await sharp({
    create: {
      width: 72,
      height: 72,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 1 },
    },
  })
    .png()
    .toBuffer()
  const fetchImpl = async (url) => {
    calls.push(url)
    return { ok: true, arrayBuffer: async () => png }
  }

  const first = await renderEmojis(['🦄'], { fetchImpl })
  const second = await renderEmojis(['🦄'], { fetchImpl })

  assert.ok(first.get('🦄')?.length)
  assert.ok(second.get('🦄')?.length)
  assert.equal(calls.length, 1)
  assert.match(calls[0], /1f984\.png$/)
})

test('buildBratSvg: el estilo colores rota la paleta por fotograma', { skip: fontSkip }, () => {
  const font = loadFont()
  const layout = fitText(font, ['hola'])
  assert.ok(layout)

  const first = buildBratSvg(font, layout, new Map(), { style: 'colores', frame: 0 })
  const second = buildBratSvg(font, layout, new Map(), { style: 'colores', frame: 1 })
  const third = buildBratSvg(font, layout, new Map(), { style: 'colores', frame: 2 })
  const fourth = buildBratSvg(font, layout, new Map(), { style: 'colores', frame: 3 })
  const fifth = buildBratSvg(font, layout, new Map(), { style: 'colores', frame: 4 })

  assert.match(first, /fill="#8ACE00"/)
  assert.match(second, /fill="#FFFFFF"/)
  assert.match(third, /fill="#0095F6"/)
  assert.match(third, /fill="#FF1E1E"/)
  assert.match(fourth, /fill="#FF2A85"/)
  assert.match(fifth, /fill="#FFD600"/)
})

test('buildBratSvg escapa el texto del usuario', { skip: fontSkip }, () => {
  const font = loadFont()
  const layout = fitText(font, [`&<>"`])
  assert.ok(layout)

  const svg = buildBratSvg(font, layout, new Map(), { style: 'blanco' })
  assert.match(svg, /&amp;&lt;&gt;&quot;/)
  assert.doesNotMatch(svg, /<text[^>]*>&<>/)
})

test('renderBratPng y createStickerMedia generan buffers válidos', { skip: fontSkip }, async () => {
  const font = loadFont()
  const layout = fitText(font, ['hola PixelBot'])
  assert.ok(layout)

  const png = await renderBratPng(font, layout, new Map(), { style: 'verde' })
  const meta = await sharp(png).metadata()
  assert.equal(meta.width, 512)
  assert.equal(meta.height, 512)
  assert.equal(meta.format, 'png')

  const sticker = await createStickerMedia(png)
  assert.equal(sticker.sticker.subarray(8, 12).toString(), 'WEBP')
  assert.equal(sticker.isAnimated, false)
  assert.ok(sticker.sticker.length > 0)
})

test('.write 6 hola 😂 envía un sticker animado', { skip: fontSkip || ffmpegSkip || emojiSkip }, async () => {
  const sent = []
  const replies = []
  const previousTemp = config.paths.temp
  config.paths.temp = tmpDir

  try {
    await withoutNetwork(() =>
      writeCommand.run({
        argsText: '6 hola 😂',
        message: { message: {} },
        reply: async (text) => {
          replies.push(String(text || ''))
        },
        send: async (content) => {
          sent.push(content)
        },
      }),
    )
  } finally {
    config.paths.temp = previousTemp
  }

  assert.equal(sent.length, 1)
  assert.equal(sent[0].isAnimated, true)
  assert.equal(sent[0].width, 512)
  assert.equal(sent[0].height, 512)
  assert.equal(sent[0].sticker.subarray(8, 12).toString(), 'WEBP')
  assert.deepEqual(replies, [])
})

test('.write hola 😂🔥 envía el sticker sin descartar emojis', { skip: fontSkip || emojiSkip }, async () => {
  const sent = []
  const replies = []

  await withoutNetwork(() =>
    writeCommand.run({
      argsText: 'hola 😂🔥',
      message: { message: {} },
      reply: async (text) => {
        replies.push(String(text || ''))
      },
      send: async (content) => {
        sent.push(content)
      },
    }),
  )

  assert.equal(sent.length, 1)
  assert.equal(sent[0].isAnimated, false)
  assert.equal(sent[0].sticker.subarray(8, 12).toString(), 'WEBP')
  assert.deepEqual(replies, [])
})

test('buildAnimatedSticker genera un WebP animado con los 5 fotogramas', { skip: fontSkip || ffmpegSkip }, async () => {
  const font = loadFont()
  const layout = fitText(font, ['hola'])
  assert.ok(layout)

  const result = await buildAnimatedSticker(font, layout, new Map(), {
    style: 'colores',
    tempDir: tmpDir,
    fps: 5,
    maxBytes: 500 * 1024,
  })

  assert.equal(result.isAnimated, true)
  assert.equal(result.width, 512)
  assert.equal(result.height, 512)
  assert.equal(result.sticker.subarray(8, 12).toString(), 'WEBP')
  assert.ok(result.sticker.length <= 500 * 1024)

  const meta = await sharp(result.sticker, { animated: true }).metadata()
  assert.equal(meta.format, 'webp')
  assert.equal(meta.pages, 5)
})
