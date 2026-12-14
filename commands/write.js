import fs from 'node:fs'
import opentype from 'opentype.js'
import sharp from 'sharp'
import config from '../config.js'
import { createStickerMedia } from '../utils/stickers.js'
import { extractText, getMentionedJids, getQuotedMessage } from '../utils/media.js'
import { filterRenderable, graphemes, isEmojiCluster, renderEmojis } from '../utils/emoji.js'
import { findParticipant, groupMetadata, isGroupJid } from '../utils/roles.js'

const SIZE = 512
const MARGIN = 40
const MIN_FONT_SIZE = 12
const MAX_FONT_SIZE = 200
const LINE_SPACING = 1.15
const EMOJI_WIDTH = 1
const EMOJI_ASCENT = 0.85

let cachedFont = null

export function loadFont() {
  if (cachedFont) return cachedFont

  const data = fs.readFileSync(config.write.fontFile)
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  cachedFont = opentype.parse(buffer)
  return cachedFont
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
    if (segment.type === 'emoji') width += EMOJI_WIDTH * size
    else width += font.getAdvanceWidth(segment.value, size)
  }

  return width
}

function wrapParagraph(font, paragraph, size, maxWidth) {
  if (!paragraph) return ['']

  const lines = []
  let line = ''

  for (const word of paragraph.split(' ')) {
    const candidate = line ? `${line} ${word}` : word

    if (line && measure(font, candidate, size) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }

  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

function layoutLines(font, paragraphs, size, maxWidth) {
  return paragraphs.flatMap((paragraph) => wrapParagraph(font, paragraph, size, maxWidth))
}

function lineMetrics(font, size) {
  const scale = size / font.unitsPerEm
  const ascent = font.ascender * scale
  const descent = -font.descender * scale
  const lineHeight = (ascent + descent) * LINE_SPACING

  return { ascent, descent, lineHeight }
}

function blockHeight(font, lineCount, size) {
  const { ascent, descent, lineHeight } = lineMetrics(font, size)
  return ascent + descent + Math.max(0, lineCount - 1) * lineHeight
}

export function fitText(font, paragraphs) {
  const maxWidth = SIZE - MARGIN * 2
  const maxHeight = SIZE - MARGIN * 2

  let best = null
  let low = MIN_FONT_SIZE
  let high = MAX_FONT_SIZE

  while (low <= high) {
    const size = Math.floor((low + high) / 2)
    const lines = layoutLines(font, paragraphs, size, maxWidth)
    const height = blockHeight(font, lines.length, size)
    const width = Math.max(0, ...lines.map((line) => measure(font, line, size)))

    if (height <= maxHeight && width <= maxWidth) {
      best = { size, lines }
      low = size + 1
    } else {
      high = size - 1
    }
  }

  if (best) return best

  return null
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

export function buildSvg(font, { size, lines }, emojiMap) {
  const { ascent, lineHeight } = lineMetrics(font, size)
  const top = (SIZE - blockHeight(font, lines.length, size)) / 2
  const paths = []
  const images = []

  lines.forEach((line, index) => {
    if (!line) return

    const width = measure(font, line, size)
    let x = (SIZE - width) / 2
    const baseline = top + ascent + index * lineHeight

    for (const segment of segmentsOf(line)) {
      if (segment.type === 'emoji') {
        const png = emojiMap.get(segment.value)

        if (png) {
          images.push(
            `<image x="${round(x)}" y="${round(baseline - size * EMOJI_ASCENT)}" width="${round(size * EMOJI_WIDTH)}" height="${round(size)}" href="data:image/png;base64,${png.toString('base64')}"/>`,
          )
        }

        x += size * EMOJI_WIDTH
        continue
      }

      paths.push(font.getPath(segment.value, x, baseline, size).toPathData(2))
      x += font.getAdvanceWidth(segment.value, size)
    }
  })

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`,
    `<rect width="${SIZE}" height="${SIZE}" fill="#ffffff"/>`,
    `<path d="${paths.join(' ')}" fill="#000000"/>`,
    images.join(''),
    '</svg>',
  ].join('')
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
  usage: '.write <texto>',
  description: 'Crea un sticker con texto (acepta emojis; o responde a un mensaje). args: texto.',

  async run(ctx) {
    let rawText = ctx.argsText

    if (!rawText) {
      const quoted = getQuotedMessage(ctx.message.message)
      if (quoted) rawText = extractText(quoted.message).trim()
    }

    if (rawText) rawText = await resolveMentions(rawText, ctx)

    if (!rawText) {
      await ctx.reply(
        'Escribe el texto despues de .write o responde a un mensaje de texto con .write.',
      )
      return
    }

    const charCount = graphemes(rawText).length
    if (charCount > config.write.maxChars) {
      await ctx.reply(
        `El texto tiene ${charCount} caracteres y el maximo es ${config.write.maxChars}. Acortalo un poco.`,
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
        'Hay una palabra demasiado larga para que quepa en el sticker. Acortala o separala con espacios.',
      )
      return
    }

    let sticker
    try {
      const png = await sharp(Buffer.from(buildSvg(font, layout, emojiMap))).png().toBuffer()
      sticker = await createStickerMedia(png)
    } catch (error) {
      console.log(`[ERROR] No pude crear el texto: ${error.message}`)
      await ctx.reply('No pude crear la imagen con el texto. Intenta de nuevo.')
      return
    }

    await ctx.send(sticker)

    if (removed.length) {
      const shown = removed.slice(0, 20).join(' ')
      const suffix = removed.length > 20 ? ' ...' : ''
      await ctx.reply(`Quite caracteres que no pude dibujar: ${shown}${suffix}`)
    }
  },
}
