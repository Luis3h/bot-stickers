import {
  downloadMediaMessage,
  getContentType,
  normalizeMessageContent,
} from '@whiskeysockets/baileys'

function contentOf(rawMessage) {
  return normalizeMessageContent(rawMessage) || rawMessage
}

export function extractText(rawMessage) {
  const message = contentOf(rawMessage)
  if (!message) return ''

  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.audioMessage?.caption ||
    message.documentMessage?.caption ||
    ''
  )
}

export function describeMessage(rawMessage) {
  const message = contentOf(rawMessage)
  if (!message) return 'sin contenido'
  if (message.imageMessage) return 'imagen'
  if (message.videoMessage) return message.videoMessage.gifPlayback ? 'GIF' : 'video'
  if (message.stickerMessage) return 'sticker'
  if (message.audioMessage) return 'audio'
  if (message.documentMessage) return 'documento'
  if (extractText(rawMessage)) return 'texto'
  return 'otro'
}

function isAudioDocument(message) {
  const document = message?.documentMessage
  if (!document) return false

  if (/^audio\//i.test(String(document.mimetype || ''))) return true

  return /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i.test(String(document.fileName || ''))
}

export function classifyContent(message) {
  if (!message) return null
  if (message.imageMessage) return 'image'
  if (message.videoMessage) return 'video'
  if (message.audioMessage) return 'audio'
  if (isAudioDocument(message)) return 'audio'
  return null
}

function contextInfoOf(message) {
  const type = message ? getContentType(message) : null
  return type ? message[type]?.contextInfo : null
}

function mentionsOf(message) {
  const ids = contextInfoOf(message)?.mentionedJid
  return Array.isArray(ids) ? ids.filter(Boolean) : []
}

// WhatsApp incluye en el texto la mencion como "@<numero>". Devolvemos los JIDs
// mencionados (del mensaje actual y del citado) para poder reemplazarlos.
export function getMentionedJids(rawMessage) {
  const message = contentOf(rawMessage)
  if (!message) return []

  const ids = [...mentionsOf(message)]
  const quoted = getQuotedMessage(rawMessage)
  if (quoted) ids.push(...mentionsOf(quoted.message))

  return [...new Set(ids.filter(Boolean))]
}

export function getQuotedMessage(rawMessage) {
  const message = contentOf(rawMessage)
  const contextInfo = contextInfoOf(message)
  const quoted = contextInfo?.quotedMessage
  if (!quoted) return null

  return {
    key: {
      remoteJid: rawMessage.key?.remoteJid,
      id: contextInfo.stanzaId,
      participant: contextInfo.participant,
    },
    message: contentOf(quoted),
  }
}

// Encuesta nativa (creacion). Sirve para distinguir una cita de encuesta de
// una cita normal antes de buscar su id en la base.
export function isPollMessage(rawMessage) {
  const message = contentOf(rawMessage)
  if (!message) return false
  const type = getContentType(message)
  return (
    type === 'pollCreationMessage' ||
    type === 'pollCreationMessageV2' ||
    type === 'pollCreationMessageV3'
  )
}

export function resolveMedia(rawMessage) {
  const message = contentOf(rawMessage)
  const directKind = classifyContent(message)

  if (directKind) {
    return {
      kind: directKind,
      source: 'direct',
      target: { key: rawMessage.key, message },
    }
  }

  const quoted = getQuotedMessage(rawMessage)
  const quotedKind = quoted ? classifyContent(quoted.message) : null

  if (quotedKind) {
    return { kind: quotedKind, source: 'quoted', target: quoted }
  }

  return null
}

// Media del que se puede sacar una pista de audio: video, audio o sticker
// (incluido un sticker citado). Las imagenes quedan fuera porque nunca traen
// sonido. Se mantiene aparte de resolveMedia para no cambiar el significado de
// los comandos que ya lo usan (.s, .ss, .fotoaudio, .audio).
export function resolveExtractableMedia(rawMessage) {
  const message = contentOf(rawMessage)
  if (!message) return null

  if (message.stickerMessage) {
    return { kind: 'sticker', source: 'direct', target: { key: rawMessage.key, message } }
  }

  const media = resolveMedia(rawMessage)
  if (media) return media.kind === 'image' ? null : media

  const quoted = getQuotedMessage(rawMessage)
  if (quoted?.message?.stickerMessage) {
    return { kind: 'sticker', source: 'quoted', target: quoted }
  }

  return null
}

export async function downloadMedia(target) {
  const buffer = await downloadMediaMessage(target, 'buffer', {})

  if (!buffer || buffer.length === 0) {
    throw new Error('El archivo descargado esta vacio')
  }

  return buffer
}
