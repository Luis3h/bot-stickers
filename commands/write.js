import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import opentype from 'opentype.js'
import sharp from 'sharp'
import { Exif } from 'wa-sticker-formatter'
import config from '../config.js'
import { BUNDLED_FONT } from '../utils/platform.js'
import { createStickerMedia } from '../utils/stickers.js'
import { sendBotSticker } from '../utils/channel.js'
import { extractText, getMentionedJids, getQuotedMessage } from '../utils/media.js'
import { filterRenderable, graphemes, isEmojiCluster, renderEmojis } from '../utils/emoji.js'
import { findParticipant, groupMetadata, isGroupJid } from '../utils/roles.js'
import { removeTempDir } from '../utils/temp.js'

const execFileAsync = promisify(execFile)

const SIZE = 512
const PADDING = config.write.padding ?? 28
const MIN_FONT_SIZE = 26
const MAX_FONT_SIZE = 210
const FONT_STEP = 2
const LINE_HEIGHT = 1.12
const EMOJI_ADVANCE = 1.05
const EMOJI_ASCENT = 0.9
const EMBEDDED_FONT_FAMILY = 'PixelBotWrite'
const FONT_FAMILY = `${EMBEDDED_FONT_FAMILY}, Arial, Helvetica, Liberation Sans, sans-serif`
const FONT_WEIGHT = '500'

// La fuente resuelta por plataforma se incrusta en el SVG: asi el render no
// depende de que el sistema tenga instalada la misma fuente que se midio.
let fontFaceCache = { file: '', css: '' }

function fontFaceCss(fontFile = cachedFontFile || config.write.fontFile) {
  if (fontFaceCache.file === fontFile) return fontFaceCache.css

  let css = ''
  try {
    if (fontFile && fs.existsSync(fontFile)) {
      const encoded = fs.readFileSync(fontFile).toString('base64')
      css = `@font-face{font-family:'${EMBEDDED_FONT_FAMILY}';src:url(data:font/ttf;base64,${encoded});}`
    }
  } catch {
    css = ''
  }

  fontFaceCache = { file: fontFile, css }
  return css
}

// 210, 208, ... 28 y tambien 26 para no saltarse el minimo por el paso de 2.
const FONT_SIZES = (() => {
  const sizes = []
  for (let size = MAX_FONT_SIZE; size >= MIN_FONT_SIZE; size -= FONT_STEP) sizes.push(size)
  if (sizes[sizes.length - 1] !== MIN_FONT_SIZE) sizes.push(MIN_FONT_SIZE)
  return sizes
})()
const ANIMATED_FPS = config.write.animatedFps ?? 5
const ANIMATED_MAX_BYTES = config.write.animatedMaxSize ?? 500 * 1024
const ANIMATED_QUALITIES = [80, 60, 40, 20]

// Los seis diseños Brat de .write. Cada estilo conserva sus alias historicos:
// el mapa de abajo permite sumar estilos nuevos sin tocar el parseo.
export const WRITE_STYLES = {
  blanco: {
    id: 'blanco',
    label: 'Blanco',
    aliases: ['1', 'blanco', 'white'],
    background: '#FFFFFF',
    foreground: '#000000',
  },
  verde: {
    id: 'verde',
    label: 'Verde',
    aliases: ['2', 'verde', 'brat'],
    background: '#8ACE00',
    foreground: '#000000',
  },
  remix: {
    id: 'remix',
    label: 'Remix',
    aliases: ['3', 'remix', 'espejo'],
    background: '#8ACE00',
    foreground: '#000000',
    mirror: true,
  },
  tachado: {
    id: 'tachado',
    label: 'Tachado',
    aliases: ['4', 'tachado', 'garabato'],
    background: '#8ACE00',
    foreground: '#000000',
    scribble: true,
  },
  sweat: {
    id: 'sweat',
    label: 'Sweat',
    aliases: ['5', 'sweat'],
    background: '#0095F6',
    foreground: '#FF1E1E',
  },
  colores: {
    id: 'colores',
    label: 'Colores',
    aliases: ['6', 'colores', 'animado', 'gif'],
    animated: true,
    frames: [
      { background: '#8ACE00', foreground: '#000000' },
      { background: '#FFFFFF', foreground: '#000000' },
      { background: '#0095F6', foreground: '#FF1E1E' },
      { background: '#FF2A85', foreground: '#000000' },
      { background: '#FFD600', foreground: '#000000' },
    ],
  },
}

const STYLE_ALIASES = new Map()

for (const style of Object.values(WRITE_STYLES)) {
  for (const alias of style.aliases) {
    STYLE_ALIASES.set(String(alias).toLowerCase(), style.id)
  }
}

const HELP_TOKENS = new Set(['help', 'ayuda', '-h'])

export const WRITE_HELP_TEXT = [
  '➤ `INSTRUCCIONES .WRITE` ❗',
  '',
  '> Escribe el número (o nombre) del estilo y tu texto para crear tu sticker.',
  '',
  '» Estilos disponibles:',
  '1. *Blanco* — fondo blanco, texto justificado',
  '2. *Verde* — el clásico del álbum',
  '3. *Remix* — verde con el texto en espejo',
  '4. *Tachado* — verde con un garabato encima',
  '5. *Sweat* — azul con letras rojas',
  '6. *Colores* — animado, cambia de colores',
  '',
  '» Ejemplo de uso:',
  '.write 2 Sigan el canal de PixelBot',
  '.write 6 hola',
  '> Sin número sale el estilo 1.',
].join('\n')

let cachedFont = null
let cachedFontFile = ''

function toArrayBuffer(data) {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

// opentype.js 2.0.0 falla al aplicar el GSUB de algunas fuentes del sistema
// justo al medir texto; medir una palabra corta detecta esa incompatibilidad.
function probeFont(font) {
  font.getAdvanceWidth('hola', 10)
}

// Devuelve la primera fuente que se pueda leer, parsear y medir.
export function pickUsableFont(
  candidates,
  { read = fs.readFileSync, parse = opentype.parse, probe = probeFont } = {},
) {
  const seen = new Set()

  for (const file of candidates) {
    if (!file || seen.has(file)) continue
    seen.add(file)

    try {
      const font = parse(toArrayBuffer(read(file)))
      probe(font)
      return { font, file }
    } catch {
      // Fuente ilegible o incompatible: se prueba la siguiente.
    }
  }

  return null
}

export function loadFont() {
  if (cachedFont) return cachedFont

  const picked = pickUsableFont([config.write.fontFile, BUNDLED_FONT])
  if (!picked) throw new Error('no hay ninguna fuente usable')

  cachedFont = picked.font
  cachedFontFile = picked.file
  return cachedFont
}

export function resolveWriteStyle(value) {
  const key = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^--/, '')
  const id = STYLE_ALIASES.get(key)
  return id ? WRITE_STYLES[id] : null
}

// Acepta ".write 2 texto", ".write --brat texto" o ".write texto" (estilo 1).
// Un numero fuera de 1-6 no es estilo: se conserva como parte del texto.
export function parseWriteArgs(raw) {
  const text = String(raw ?? '').trim()

  if (!text) {
    return { help: true, style: 'blanco', text: '', explicitStyle: false }
  }

  const [first, ...rest] = text.split(/\s+/)
  const token = first.toLowerCase()
  const bare = token.replace(/^--/, '')

  if (HELP_TOKENS.has(token) || HELP_TOKENS.has(bare)) {
    return { help: true, style: 'blanco', text: '', explicitStyle: false }
  }

  const style = resolveWriteStyle(token)

  if (style) {
    return {
      help: false,
      style: style.id,
      text: rest.join(' ').trim(),
      explicitStyle: true,
    }
  }

  return { help: false, style: 'blanco', text, explicitStyle: false }
}

// Se respeta el texto tal como lo escribió el usuario (mayúsculas incluidas).
export function stylizeText(value) {
  return String(value ?? '')
}

export function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function cleanText(rawText, font) {
  const removed = new Set()

  const paragraphs = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      let cleaned = ''

      for (const cluster of graphemes(line)) {
        if (cluster === '\t' || cluster === ' ') {
          cleaned += ' '
          continue
        }

        if (cluster === '\u200d' || cluster === '\ufe0f' || cluster === '\ufe0e') continue

        if (isEmojiCluster(cluster)) {
          cleaned += cluster
          continue
        }

        const textCluster = cluster
          .replace(/\u200d/g, '')
          .replace(/\ufe0f/g, '')
          .replace(/\ufe0e/g, '')

        if (!textCluster) continue

        const supported = [...textCluster].every((char) => font.charToGlyphIndex(char))

        if (supported) cleaned += textCluster
        else removed.add(textCluster)
      }

      return cleaned.replace(/ +/g, ' ').trim()
    })

  while (paragraphs.length && !paragraphs[0]) paragraphs.shift()
  while (paragraphs.length && !paragraphs[paragraphs.length - 1]) paragraphs.pop()

  return { paragraphs, removed: [...removed] }
}

export function segmentsOf(line) {
  const segments = []
  let text = ''

  for (const cluster of graphemes(line)) {
    if (isEmojiCluster(cluster)) {
      if (text) {
        segments.push({ type: 'text', value: text })
        text = ''
      }
      segments.push({ type: 'emoji', value: cluster })
    } else {
      text += cluster
    }
  }

  if (text) segments.push({ type: 'text', value: text })
  return segments
}

export function measure(font, text, size) {
  let width = 0

  for (const segment of segmentsOf(text)) {
    if (segment.type === 'emoji') width += EMOJI_ADVANCE * size
    else width += font.getAdvanceWidth(segment.value, size)
  }

  return width
}

function spaceWidth(font, size) {
  return font.getAdvanceWidth(' ', size)
}

function lineWidth(font, words, size) {
  if (!words.length) return 0
  const wordsWidth = words.reduce((total, word) => total + measure(font, word, size), 0)
  return wordsWidth + spaceWidth(font, size) * (words.length - 1)
}

function wrapWords(font, words, size, maxWidth) {
  const lines = []
  let current = []

  for (const word of words) {
    const candidate = [...current, word]

    if (current.length && lineWidth(font, candidate, size) > maxWidth) {
      lines.push(current)
      current = [word]
    } else {
      current = candidate
    }
  }

  if (current.length) lines.push(current)
  return lines.length ? lines : [[]]
}

function layoutLines(font, paragraphs, size, maxWidth) {
  return paragraphs.flatMap((paragraph) => {
    const words = String(paragraph || '').split(/\s+/).filter(Boolean)
    const wrapped = words.length ? wrapWords(font, words, size, maxWidth) : [[]]

    return wrapped.map((lineWords, index) => ({
      words: lineWords,
      text: lineWords.join(' '),
      last: index === wrapped.length - 1,
    }))
  })
}

export function fitText(font, paragraphs) {
  const maxWidth = SIZE - PADDING * 2
  const maxHeight = SIZE - PADDING * 2

  // Se queda con el primer tamaño (el más grande) que quepa completo.
  for (const size of FONT_SIZES) {
    const lines = layoutLines(font, paragraphs, size, maxWidth)
    const width = Math.max(0, ...lines.map((line) => lineWidth(font, line.words, size)))
    const height = lines.length * size * LINE_HEIGHT

    if (width <= maxWidth && height <= maxHeight) {
      return { size, lines }
    }
  }

  return null
}

function baselineOffset(font, size) {
  const ascent = (font.ascender / font.unitsPerEm) * size
  const descent = (-font.descender / font.unitsPerEm) * size
  const lineHeight = size * LINE_HEIGHT
  return ascent + (lineHeight - ascent - descent) / 2
}

function round(value) {
  return Math.round(value * 100) / 100
}

function collectEmojis(paragraphs) {
  const clusters = []

  for (const paragraph of paragraphs) {
    for (const cluster of graphemes(paragraph)) {
      if (isEmojiCluster(cluster)) clusters.push(cluster)
    }
  }

  return clusters
}

export function paletteFor(styleId, frame = 0) {
  const style = resolveWriteStyle(styleId) || WRITE_STYLES.blanco

  if (Array.isArray(style.frames) && style.frames.length) {
    return style.frames[Math.abs(frame) % style.frames.length]
  }

  return { background: style.background, foreground: style.foreground }
}

// Garabato de marcador: tres trazos irregulares que cruzan el bloque de texto
// sin taparlo por completo.
function scribbleSvg(top, height) {
  const left = PADDING
  const right = SIZE - PADDING
  const x = (amount) => round(left + (right - left) * amount)
  const y = (amount) => round(top + height * amount)
  const stroke = (d, width) =>
    `<path d="${d}" fill="none" stroke="#000000" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`

  return [
    stroke(
      `M ${x(0)} ${y(0.34)} C ${x(0.16)} ${y(0.18)}, ${x(0.3)} ${y(0.44)}, ${x(0.46)} ${y(0.28)} S ${x(0.72)} ${y(0.38)}, ${x(1)} ${y(0.2)}`,
      12,
    ),
    stroke(
      `M ${x(0.02)} ${y(0.58)} C ${x(0.2)} ${y(0.72)}, ${x(0.38)} ${y(0.46)}, ${x(0.55)} ${y(0.62)} S ${x(0.82)} ${y(0.5)}, ${x(0.98)} ${y(0.7)}`,
      10,
    ),
    stroke(
      `M ${x(0.08)} ${y(0.82)} C ${x(0.28)} ${y(0.7)}, ${x(0.42)} ${y(0.94)}, ${x(0.62)} ${y(0.8)} S ${x(0.86)} ${y(0.88)}, ${x(0.94)} ${y(0.74)}`,
      14,
    ),
  ].join('')
}

function normalizeLines(lines) {
  const list = Array.isArray(lines) ? lines : []

  return list.map((line, index) =>
    typeof line === 'string' ? { text: line, last: index === list.length - 1 } : line,
  )
}

export function buildBratSvg(font, { size, lines }, emojiMap, options = {}) {
  const style = resolveWriteStyle(options.style) || WRITE_STYLES.blanco
  const palette = paletteFor(style.id, options.frame ?? 0)
  const fontFace = fontFaceCss(options.fontFile)
  const normalized = normalizeLines(lines)
  const lineHeight = size * LINE_HEIGHT
  const block = normalized.length * lineHeight
  const top = (SIZE - block) / 2
  const maxWidth = SIZE - PADDING * 2
  const baselineShift = baselineOffset(font, size)
  const body = []

  normalized.forEach((line, index) => {
    const words = Array.isArray(line.words)
      ? line.words.filter(Boolean)
      : String(line.text || '').split(/\s+/).filter(Boolean)

    if (!words.length) return

    const baseline = top + index * lineHeight + baselineShift
    const widths = words.map((word) => measure(font, word, size))
    const totalWords = widths.reduce((total, width) => total + width, 0)
    const justify = !line.last && words.length >= 2
    const gap = justify
      ? (maxWidth - totalWords) / (words.length - 1)
      : spaceWidth(font, size)
    // Las líneas cortas, la última y las de una sola palabra se centran; solo
    // las intermedias con 2+ palabras se estiran de borde a borde.
    let cursor = justify ? PADDING : (SIZE - lineWidth(font, words, size)) / 2

    words.forEach((word, wordIndex) => {
      for (const segment of segmentsOf(word)) {
        if (segment.type === 'emoji') {
          const png = emojiMap?.get(segment.value)
          const emojiSize = size * EMOJI_ADVANCE

          if (png) {
            body.push(
              `<image x="${round(cursor)}" y="${round(baseline - emojiSize * EMOJI_ASCENT)}" width="${round(emojiSize)}" height="${round(emojiSize)}" href="data:image/png;base64,${png.toString('base64')}"/>`,
            )
          }

          cursor += emojiSize
          continue
        }

        body.push(
          `<text x="${round(cursor)}" y="${round(baseline)}" font-family="${FONT_FAMILY}" font-weight="${FONT_WEIGHT}" font-size="${round(size)}" fill="${palette.foreground}">${xmlEscape(segment.value)}</text>`,
        )
        cursor += font.getAdvanceWidth(segment.value, size)
      }

      if (wordIndex < words.length - 1) cursor += gap
    })
  })

  const blockContent = [
    `<g>${body.join('')}</g>`,
    style.scribble ? scribbleSvg(top, block) : '',
  ].join('')

  const content = style.mirror
    ? `<g transform="translate(${SIZE}, 0) scale(-1, 1)">${blockContent}</g>`
    : blockContent

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" text-rendering="geometricPrecision">`,
    fontFace ? `<defs><style>${fontFace}</style></defs>` : '',
    `<rect width="${SIZE}" height="${SIZE}" fill="${palette.background}"/>`,
    content,
    '</svg>',
  ].join('')
}

// Compatibilidad con el nombre anterior del generador SVG.
export const buildSvg = buildBratSvg

export async function renderBratPng(font, layout, emojiMap, options = {}) {
  const svg = buildBratSvg(font, layout, emojiMap, options)
  return sharp(Buffer.from(svg)).png().toBuffer()
}

async function runFfmpeg(args, timeout = 60000) {
  return execFileAsync(config.ffmpegPath, args, {
    timeout,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  })
}

let animatedWebpEncoder = 'libwebp_anim'

export async function encodeAnimatedWebp(
  frames,
  {
    fps = ANIMATED_FPS,
    maxBytes = ANIMATED_MAX_BYTES,
    tempDir = config.paths.temp,
    qualities = ANIMATED_QUALITIES,
  } = {},
) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('No hay fotogramas para animar')
  }

  fs.mkdirSync(tempDir, { recursive: true })
  const dir = fs.mkdtempSync(path.join(tempDir, 'write-webp-'))

  try {
    frames.forEach((frame, index) => {
      fs.writeFileSync(path.join(dir, `frame-${String(index + 1).padStart(2, '0')}.png`), frame)
    })

    const output = path.join(dir, 'output.webp')
    const args = (quality) => [
      '-v', 'error', '-y',
      '-framerate', String(fps),
      '-start_number', '1',
      '-i', path.join(dir, 'frame-%02d.png'),
      '-an', '-sn', '-dn',
      '-vf', 'format=rgba',
      '-c:v', animatedWebpEncoder,
      '-threads', '2',
      '-quality', String(quality),
      '-compression_level', '4',
      '-loop', '0',
      '-f', 'webp',
      output,
    ]

    let best = null

    for (const quality of qualities) {
      try {
        await runFfmpeg(args(quality))
      } catch (error) {
        if (
          animatedWebpEncoder === 'libwebp_anim' &&
          /unknown encoder 'libwebp_anim'/i.test(String(error.stderr || error.message))
        ) {
          animatedWebpEncoder = 'libwebp'
          await runFfmpeg(args(quality))
        } else {
          throw error
        }
      }

      const raw = fs.readFileSync(output)

      if (!best || raw.length < best.length) best = raw
      if (raw.length <= maxBytes) {
        best = raw
        break
      }
    }

    if (!best?.length) throw new Error('No pude generar el sticker animado')

    const sticker = await new Exif({
      pack: config.pack,
      author: config.author,
      type: config.sticker.type,
    }).add(best)

    return { sticker, isAnimated: true, width: SIZE, height: SIZE }
  } finally {
    removeTempDir(dir)
  }
}

export async function buildAnimatedSticker(font, layout, emojiMap, options = {}) {
  const style = resolveWriteStyle(options.style) || WRITE_STYLES.colores
  const frameCount = style.frames?.length || 1
  const frames = []

  for (let frame = 0; frame < frameCount; frame += 1) {
    frames.push(await renderBratPng(font, layout, emojiMap, { style: style.id, frame }))
  }

  return encodeAnimatedWebp(frames, options)
}

const RAW_MENTION = /@\d{5,}/g
// Marcas invisibles que algunos clientes de WhatsApp meten alrededor de una mencion.
const INVISIBLE_MARKS = /[\u200e\u200f\u2066\u2067\u2068\u2069]/g

function userOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0]
}

function displayNameOf(participant) {
  const name = String(participant?.name || participant?.notify || participant?.verifiedName || '').trim()
  // Si solo hay un numero no sirve como reemplazo: preferimos quitar la mencion.
  return name && !/^\d+$/.test(name) ? name : ''
}

function participantAliases(participant) {
  return [participant?.id, participant?.lid, participant?.phoneNumber]
    .map(userOf)
    .filter(Boolean)
}

function findParticipantByUser(metadata, user) {
  if (!metadata?.participants || !user) return null

  return (
    metadata.participants.find((participant) => participantAliases(participant).includes(user)) || null
  )
}

function resolveWith(metadata, jids) {
  return jids.map((mentioned) => {
    const participant =
      findParticipant(metadata, mentioned) || findParticipantByUser(metadata, userOf(mentioned))

    return {
      user: userOf(mentioned),
      aliases: [...new Set([userOf(mentioned), ...participantAliases(participant)].filter(Boolean))],
      name: displayNameOf(participant),
    }
  })
}

function replaceMentionToken(value, user, replacement) {
  const escaped = String(user).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return value.replace(new RegExp(`@${escaped}(?!\\d)`, 'g'), () => replacement)
}

function cleanWhitespace(value) {
  return value.replace(/[ \t]{2,}/g, ' ').trim()
}

// Cambia "@<numero>" (como llegan las menciones de WhatsApp) por el nombre de la
// persona mencionada. Si no hay nombre disponible, la mencion se elimina.
// WhatsApp puede usar el telefono en el texto y el LID en mentionedJid (o al
// reves), asi que probamos todos los identificadores de cada participante.
export async function resolveMentions(text, ctx) {
  const normalized = String(text || '').replace(INVISIBLE_MARKS, '')
  const jids = getMentionedJids(ctx.message?.message)

  if (!jids.length) {
    return cleanWhitespace(normalized.replace(RAW_MENTION, ''))
  }

  const jid = ctx.jid || ''
  const isGroup = isGroupJid(jid)
  const metadata = isGroup ? await groupMetadata(ctx.sock, jid) : null

  let resolved = resolveWith(metadata, jids)

  // Si algun participante no aparecio, probamos con datos frescos del grupo
  // (el cache pudo quedar viejo o incompleto).
  if (isGroup && resolved.some((mention) => !mention.name)) {
    const fresh = await groupMetadata(ctx.sock, jid, { fresh: true })
    if (fresh && fresh !== metadata) resolved = resolveWith(fresh, jids)
  }

  let result = normalized

  for (const mention of resolved) {
    if (!mention.name) continue

    for (const alias of mention.aliases) {
      result = replaceMentionToken(result, alias, mention.name)
    }
  }

  // Ultimo recurso: si el texto usa un identificador que no aparece en los datos
  // del participante (p. ej. telefono vs LID), reemplazamos los tokens restantes
  // en el mismo orden en que vienen las menciones.
  const tokens = [...result.matchAll(/@(\d{5,})/g)]
  if (
    tokens.length &&
    tokens.length === resolved.length &&
    resolved.every((mention) => mention.name)
  ) {
    for (let index = 0; index < tokens.length; index += 1) {
      result = replaceMentionToken(result, tokens[index][1], resolved[index].name)
    }
  }

  for (const mention of resolved) {
    if (!mention.name) console.log(`[WRITE] Mencion sin nombre: ${mention.user}`)
  }

  return cleanWhitespace(result.replace(RAW_MENTION, ''))
}

export default {
  name: 'write',
  usage: '.write [estilo] <texto>',
  description:
    'Crea un sticker Brat con texto en 6 estilos (1-6 o nombres). args: [estilo] texto.',

  async run(ctx) {
    const parsed = parseWriteArgs(ctx.argsText)
    const noArgs = !String(ctx.argsText ?? '').trim()
    const quoted = getQuotedMessage(ctx.message.message)
    const quotedText = quoted ? extractText(quoted.message).trim() : ''

    // Sin argumentos pero citando un mensaje: se mantiene el flujo de siempre.
    if (parsed.help && !(noArgs && quotedText)) {
      await ctx.reply(WRITE_HELP_TEXT)
      return
    }

    let rawText = parsed.text || quotedText

    if (rawText) rawText = await resolveMentions(rawText, ctx)

    if (!rawText) {
      await ctx.reply(
        `Escribe el texto después del estilo ${parsed.style} (ej. .write 2 hola) o responde a un mensaje de texto.`,
      )
      return
    }

    rawText = stylizeText(rawText)

    const charCount = graphemes(rawText).length
    if (charCount > config.write.maxChars) {
      await ctx.reply(
        `El texto tiene ${charCount} caracteres y el máximo es ${config.write.maxChars}. Acórtalo un poco.`,
      )
      return
    }

    let font
    try {
      font = loadFont()
    } catch (error) {
      console.log(`[ERROR] No pude cargar la fuente: ${error.message}`)
      await ctx.reply('No pude cargar la fuente Arial del sistema.')
      return
    }

    const { paragraphs, removed } = cleanText(rawText, font)

    if (!paragraphs.some((paragraph) => paragraph.length > 0)) {
      await ctx.reply('No pude dibujar el texto: Arial no soporta esos caracteres.')
      return
    }

    const emojiMap = await renderEmojis(collectEmojis(paragraphs), {
      font: config.write.emojiFont,
      fontFile: config.write.emojiFontFile,
    })

    const { paragraphs: finalParagraphs, dropped } = filterRenderable(paragraphs, emojiMap)
    removed.push(...dropped)

    if (!finalParagraphs.some((paragraph) => paragraph.length > 0)) {
      await ctx.reply('No pude dibujar el texto: no hay caracteres soportados.')
      return
    }

    const layout = fitText(font, finalParagraphs)

    if (!layout) {
      await ctx.reply(
        'Hay una palabra demasiado larga para que quepa en el sticker. Acórtala o sepárala con espacios.',
      )
      return
    }

    let sticker
    try {
      if (resolveWriteStyle(parsed.style)?.animated) {
        sticker = await buildAnimatedSticker(font, layout, emojiMap, { style: parsed.style })
      } else {
        const png = await renderBratPng(font, layout, emojiMap, { style: parsed.style })
        sticker = await createStickerMedia(png)
      }
    } catch (error) {
      console.log(`[ERROR] No pude crear el texto: ${error.message}`)
      await ctx.reply('No pude crear la imagen con el texto. Intenta de nuevo.')
      return
    }

    await sendBotSticker(ctx, sticker)

    if (removed.length) {
      const shown = removed.slice(0, 20).join(' ')
      const suffix = removed.length > 20 ? ' ...' : ''
      await ctx.reply(`Quité caracteres que no pude dibujar: ${shown}${suffix}`)
    }
  },
}
