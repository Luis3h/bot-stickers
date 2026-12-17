import { proto } from '@whiskeysockets/baileys'

// --- Lectura de Sound Stickers -------------------------------------------
// Baileys 7.0.2 no conoce los campos de sound sticker: el audio viaja en
// StickerMessage.26 y el sticker con sonido dentro de Message.134
// (audioStickerMessage, campo 1 -> Message -> stickerMessage -> audio).
// Al decodificar se perdian, asi que un sticker con sonido citado llegaba como
// un mensaje vacio y .mp3 no encontraba media. Estos helpers leen los bytes
// crudos y recuperan el AudioMessage embebido.

function readVarint(buffer, offset) {
  let value = 0
  let multiplier = 1
  let position = offset

  while (position < buffer.length) {
    const byte = buffer[position++]
    value += (byte & 0x7f) * multiplier
    if ((byte & 0x80) === 0) return { value, position }
    multiplier *= 128
    if (multiplier > Number.MAX_SAFE_INTEGER) return null
  }

  return null
}

function scanProtoFields(buffer) {
  const fields = []
  let offset = 0

  while (offset < buffer.length) {
    const key = readVarint(buffer, offset)
    if (!key) break

    const field = Math.floor(key.value / 8)
    const wireType = key.value % 8
    offset = key.position

    if (wireType === 0) {
      const value = readVarint(buffer, offset)
      if (!value) break
      offset = value.position
    } else if (wireType === 1) {
      offset += 8
    } else if (wireType === 2) {
      const length = readVarint(buffer, offset)
      if (!length) break

      const start = length.position
      const end = start + length.value
      if (end > buffer.length) break

      fields.push({ field, wireType, bytes: buffer.subarray(start, end) })
      offset = end
    } else if (wireType === 5) {
      offset += 4
    } else {
      // Grupos (3/4) no se usan en mensajes de WhatsApp.
      break
    }

    if (offset > buffer.length) break
  }

  return fields
}

function fieldBytes(fields, field) {
  return fields.find((entry) => entry.field === field && entry.wireType === 2)?.bytes || null
}

// Devuelve los bytes del AudioMessage embebido en un Message crudo, ya sea el
// sticker normal (Message.26 -> StickerMessage.26) o el sound sticker de
// WhatsApp (Message.134 -> campo 1 -> Message.stickerMessage -> audio).
export function soundStickerAudioBytes(raw) {
  if (!raw || typeof raw.length !== 'number') return null

  const top = scanProtoFields(raw)
  const sticker = fieldBytes(top, 26)
  const audio = sticker ? fieldBytes(scanProtoFields(sticker), 26) : null
  if (audio) return audio

  const wrapper = fieldBytes(top, 134)
  if (!wrapper) return null

  const innerMessage = fieldBytes(scanProtoFields(wrapper), 1)
  return innerMessage ? soundStickerAudioBytes(innerMessage) : null
}

// El servidor puede devolver solo el envoltorio 134 (sin el sticker en el
// campo 26): se reconstruye el StickerMessage desde ahi.
function stickerBytesFromAudioWrapper(raw) {
  const top = scanProtoFields(raw)
  if (fieldBytes(top, 26)) return null

  const wrapper = fieldBytes(top, 134)
  if (!wrapper) return null

  const innerMessage = fieldBytes(scanProtoFields(wrapper), 1)
  return innerMessage ? fieldBytes(scanProtoFields(innerMessage), 26) : null
}

// Rellena message.stickerMessage (y su audioMessage) a partir de los bytes
// crudos ya decodificados por Baileys. No rompe si el sticker es raro.
export function attachSoundStickerAudio(message, raw, protoModule = proto) {
  if (!message) return message

  try {
    if (!message.stickerMessage) {
      const stickerBytes = stickerBytesFromAudioWrapper(raw)
      if (stickerBytes) {
        message.stickerMessage = protoModule.Message.StickerMessage.decode(stickerBytes)
      }
    }

    if (message.stickerMessage && !message.stickerMessage.audioMessage) {
      const audioBytes = soundStickerAudioBytes(raw)
      if (audioBytes) {
        message.stickerMessage.audioMessage = protoModule.Message.AudioMessage.decode(audioBytes)
      }
    }
  } catch {
    // Un sticker con un formato inesperado no debe tumbar la decodificacion.
  }

  return message
}

let protoPatched = false

export function patchSoundStickerProto(protoModule = proto) {
  if (protoPatched) return

  const Message = protoModule.Message
  const originalMessageEncode = Message.encode
  const originalMessageDecode = Message.decode
  const originalStickerEncode = Message.StickerMessage.encode
  // Baileys 7.2+ (protococktail) ya conoce StickerMessage.audioMessage y
  // Message.audioStickerMessage; solo el Baileys viejo necesita este parche.
  const nativeStickerAudio = 'audioMessage' in Message.StickerMessage.prototype

  if (!nativeStickerAudio) {
    Message.StickerMessage.encode = function encodeStickerWithAudio(m, w) {
      w = originalStickerEncode(m, w)

      if (m?.audioMessage != null) {
        w.uint32(210).fork()
        Message.AudioMessage.encode(m.audioMessage, w).ldelim()
      }

      return w
    }
  }

  Message.encode = function encodeWithSoundSticker(m, w, q) {
    if (m?.stickerMessage?.audioMessage != null) {
      const { stickerMessage, ...rest } = m
      w = originalMessageEncode(rest, w, q)
      w.uint32(1074).fork()
      w.uint32(10).fork()
      originalMessageEncode({ stickerMessage }, w, (q ?? 0) + 1).ldelim()
      return w.ldelim()
    }

    return originalMessageEncode(m, w, q)
  }

  // Sin esto, Baileys viejo descarta el audio del sticker al decodificar y el
  // comando .mp3 (o una cita en lenguaje natural) no encuentra nada que extraer.
  Message.decode = function decodeWithSoundSticker(r, l, e, n) {
    let raw = null

    try {
      if (r && typeof r === 'object' && r.buf && typeof r.pos === 'number') {
        const start = r.pos
        const end = l === undefined ? r.len : start + l
        raw = r.buf.subarray(start, end)
      } else if (r instanceof Uint8Array) {
        raw = l === undefined ? r : r.subarray(0, l)
      }
    } catch {
      raw = null
    }

    const message = originalMessageDecode(r, l, e, n)
    return raw ? attachSoundStickerAudio(message, raw, protoModule) : message
  }

  protoPatched = true
}
