import {
  downloadMediaMessage,
  getContentType,
  normalizeMessageContent,
} from '@whiskeysockets/baileys'
import config from '../config.js'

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

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Detalle de la causa real (undici/dns/tls): "fetch failed" solo no dice nada.
export function describeErrorCause(error) {
  const cause = error?.cause
  if (!cause) return ''

  const code = cause.code ? ` ${cause.code}` : ''
  const message = cause.message ? `: ${cause.message}` : ''
  return ` (causa:${code}${message})`
}

export async function withRetries(task, { retries = 2, retryDelayMs = 1200, label = 'descarga' } = {}) {
  const attempts = Math.max(1, Math.trunc(retries) + 1)
  let lastError

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task(attempt)
    } catch (error) {
      lastError = error
      console.log(
        `[WARN] ${label} falló (intento ${attempt}/${attempts}): ${error.message}${describeErrorCause(error)}`,
      )
      if (attempt < attempts) await wait(Math.max(0, retryDelayMs) * attempt)
    }
  }

  throw lastError
}

// Descarga multimedia de WhatsApp con timeout y reintentos. `options.downloader`
// existe para las pruebas: en producción siempre es downloadMediaMessage.
export async function downloadMedia(target, options = {}) {
  const settings = {
    timeoutMs: 45000,
    retries: 2,
    retryDelayMs: 1200,
    ...(config.media?.download || {}),
    ...options,
  }
  const downloader = settings.downloader || downloadMediaMessage

  return withRetries(
    async () => {
      const buffer = await downloader(target, 'buffer', {
        signal: AbortSignal.timeout(settings.timeoutMs),
      })

      if (!buffer || buffer.length === 0) {
        throw new Error('El archivo descargado esta vacío')
      }

      return buffer
    },
    {
      retries: settings.retries,
      retryDelayMs: settings.retryDelayMs,
      label: settings.label || 'descarga de media',
    },
  )
}
