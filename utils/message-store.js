// Store en memoria de mensajes enviados/recibidos. Baileys lo consulta con
// getMessage(key) para descifrar respuestas que dependen del mensaje original
// (votos de encuesta, respuestas de eventos, reintentos...).
//
// Los secretos de encuesta importantes se persisten aparte en SQLite (ver
// utils/polls.js), así que sobreviven a un reinicio aunque este store se vacíe.

import { describeMessage, extractText } from './media.js'

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ENTRIES = 500
const MAX_MEDIA_ENTRIES = 300

const messages = new Map()
// Cache liviana solo para media: permite recuperar el mensaje original
// completo cuando una cita de WhatsApp viene recortada (sin audio, por ejemplo).
const mediaMessages = new Map()

function messageId(key) {
  if (!key) return ''
  if (typeof key === 'string') return key
  return key.id ? String(key.id) : ''
}

function prune(now = Date.now()) {
  for (const [id, entry] of messages) {
    if (now - entry.storedAt > entry.ttlMs) messages.delete(id)
  }
  while (messages.size > MAX_ENTRIES) {
    const oldest = messages.keys().next().value
    messages.delete(oldest)
  }
}

export function rememberMessage(message, { ttlMs = DEFAULT_TTL_MS } = {}) {
  const id = messageId(message?.key)
  if (!id) return null

  messages.set(id, {
    message,
    storedAt: Date.now(),
    ttlMs: Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS),
  })
  prune()
  return message
}

export function getStoredMessage(key) {
  const id = messageId(key)
  if (!id) return undefined

  const entry = messages.get(id)
  if (!entry) return undefined
  if (Date.now() - entry.storedAt > entry.ttlMs) {
    messages.delete(id)
    return undefined
  }
  return entry.message
}

// Guarda solo mensajes multimedia recientes, con tope FIFO de 300. La cita de
// WhatsApp puede traer el sticker sin su audio; el original por id sí lo tiene.
export function rememberMediaMessage(message) {
  const id = messageId(message?.key)
  if (!id) return null

  const kind = describeMessage(message?.message)
  if (kind !== 'sticker' && kind !== 'video' && kind !== 'audio' && kind !== 'documento') {
    return null
  }

  mediaMessages.set(id, message)
  while (mediaMessages.size > MAX_MEDIA_ENTRIES) {
    mediaMessages.delete(mediaMessages.keys().next().value)
  }

  return message
}

export function getStoredMediaMessage(key) {
  const id = messageId(key)
  return id ? mediaMessages.get(id) : undefined
}

export function clearMediaMessageStore() {
  mediaMessages.clear()
}

// Busca el mensaje mas reciente guardado en un chat. Con `query` solo cuenta si
// el texto o el tipo (imagen, sticker, audio...) coincide con lo pedido. Sirve
// para reenviar "el ultimo mensaje" sin obligar al usuario a citarlo.
export function findRecentMessage(jid, query = '', { excludeId = '' } = {}) {
  prune()

  const chat = String(jid || '')
  const excluded = String(excludeId || '')
  const needle = String(query || '').trim().toLowerCase()
  let found = null

  for (const entry of messages.values()) {
    const message = entry.message
    const key = message?.key
    if (!key?.id || key.id === excluded) continue
    if (chat && key.remoteJid !== chat) continue
    if (!message.message) continue

    if (needle) {
      const haystack = `${extractText(message.message)} ${describeMessage(message.message)}`.toLowerCase()
      if (!haystack.includes(needle)) continue
    }

    // El Map conserva el orden de llegada: el ultimo que cumple es el mas reciente.
    found = message
  }

  return found
}

export function forgetMessage(key) {
  const id = messageId(key)
  if (!id) return false
  return messages.delete(id)
}

export function clearMessageStore() {
  messages.clear()
}

function toBuffer(value) {
  if (!value) return null
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (typeof value === 'string') return Buffer.from(value, 'base64')
  if (value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data)
  return null
}

// Busca messageContextInfo.messageSecret incluso si Baileys envolvió el
// mensaje (deviceSentMessage, ephemeral, viewOnce, editado...).
export function extractMessageSecret(message) {
  let current = message
  const seen = new Set()

  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current)

    const secret = toBuffer(current.messageContextInfo?.messageSecret)
    if (secret) return secret

    current =
      current.deviceSentMessage?.message ||
      current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message ||
      current.editedMessage?.message ||
      current.associatedChildMessage?.message ||
      current.groupStatusMessage?.message ||
      current.groupStatusMessageV2?.message ||
      null
  }

  return null
}
