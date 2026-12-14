import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { downloadMedia, getQuotedMessage, resolveExtractableMedia } from '../utils/media.js'
import { getStoredMediaMessage } from '../utils/message-store.js'
import { audioFileName, extractAudioTrack } from '../utils/mp3.js'
import { removeTempDir } from '../utils/temp.js'

const GUIDE = [
  'Para sacar el audio necesito un video, un sticker, una nota de voz o un audio.',
  'Cítalo o mándalo con .mp3 en el texto y te lo devuelvo en MP3.',
  '',
  'Ej: .mp3 | .mp3 mi rola',
].join('\n')

const NO_AUDIO_MESSAGE =
  'Ese archivo no tiene pista de audio, así que no hay nada que extraer. ' +
  'Un sticker estático o un video mudo no traen sonido: cítame un video, una nota de voz o un audio que sí tenga.'

const STICKER_NO_AUDIO_MESSAGE =
  'Ese sticker no tiene audio. Si el audio no vino en la cita, envía .mp3 solo y luego el sticker (tienes 45 segundos).'

export const MP3_WAIT_MEDIA_MESSAGE =
  'Envía ahora el sticker con sonido, video o nota de voz (tienes 45 segundos) y te extraigo el MP3.'

const PENDING_TTL_MS = 45_000
const pendingMp3 = new Map()

function pendingKey(message) {
  const chat = message?.key?.remoteJid
  if (!chat) return ''
  const sender = message.key.participant || chat
  return `${chat}:${sender}`
}

function prunePending(now = Date.now()) {
  for (const [key, entry] of pendingMp3) {
    if (entry.expiresAt <= now) pendingMp3.delete(key)
  }
}

// Espera el proximo archivo del mismo usuario en el mismo chat. La sesion se
// consume con cualquier mensaje siguiente, sea media o no.
export function armPendingMp3(message, fileName = '', ttlMs = PENDING_TTL_MS) {
  const key = pendingKey(message)
  if (!key) return null

  prunePending()
  const entry = {
    fileName: String(fileName || '').trim(),
    expiresAt: Date.now() + Math.max(1000, Number(ttlMs) || PENDING_TTL_MS),
  }
  pendingMp3.set(key, entry)
  return entry
}

export function takePendingMp3(message) {
  const key = pendingKey(message)
  if (!key) return null

  prunePending()
  const entry = pendingMp3.get(key)
  if (!entry) return null

  pendingMp3.delete(key)
  return entry
}

export function isMp3MediaMessage(message) {
  const media = resolveExtractableMedia(message)
  return Boolean(
    media && (media.kind === 'sticker' || media.kind === 'video' || media.kind === 'audio'),
  )
}

// La cita de WhatsApp suele venir recortada (el sticker sin su AudioMessage).
// Si el bot vio el mensaje original, se prefiere esa copia completa por id.
export function quotedOriginalMessage(message) {
  const quoted = getQuotedMessage(message)
  const id = quoted?.key?.id
  return id ? getStoredMediaMessage({ id }) || null : null
}

export function resolveMp3Media(message) {
  const original = quotedOriginalMessage(message)
  if (original) {
    const media = resolveExtractableMedia(original.message)
    if (media) return media
  }

  return resolveExtractableMedia(message)
}

// Chunks de texto donde un sticker puede guardar el audio como Base64.
const TEXT_CHUNKS = new Set(['EXIF', 'XMP '])

// Chunks puros de imagen: ahi un FF FB casual no es un frame MP3.
const IMAGE_CHUNKS = new Set(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP', 'VP8X'])

const MPEG1_LAYER3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG2_LAYER3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
const MPEG_SAMPLE_RATES = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  2.5: [11025, 12000, 8000],
}

function ascii(buffer, start, end) {
  return buffer.toString('latin1', start, end)
}

function riffChunks(buffer) {
  if (
    buffer.length < 12 ||
    ascii(buffer, 0, 4) !== 'RIFF' ||
    ascii(buffer, 8, 12) !== 'WEBP'
  ) {
    return []
  }

  const riffEnd = Math.min(buffer.length, 8 + buffer.readUInt32LE(4))
  const chunks = []
  let offset = 12

  while (offset + 8 <= riffEnd) {
    const fourCC = ascii(buffer, offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const start = offset + 8
    const end = Math.min(start + size, buffer.length)

    chunks.push({ fourCC, start, end })
    offset = start + size + (size % 2)
  }

  return chunks
}

// Fin real de un stream Ogg: recorre paginas hasta la que trae el flag EOS.
function oggStreamEnd(buffer, start, limit) {
  let offset = start

  while (offset + 27 <= limit && ascii(buffer, offset, offset + 4) === 'OggS') {
    const headerType = buffer[offset + 5]
    const segments = buffer[offset + 26]
    const headerSize = 27 + segments
    if (offset + headerSize > limit) break

    let dataSize = 0
    for (let index = 0; index < segments; index += 1) {
      dataSize += buffer[offset + 27 + index]
    }

    const pageEnd = offset + headerSize + dataSize
    if (pageEnd > limit) break
    if (headerType & 0x04) return pageEnd
    offset = pageEnd
  }

  return null
}

// Encabezado MPEG valido (version, layer III, bitrate y sample rate reales).
function mpegFrame(buffer, offset, limit) {
  if (offset + 4 > limit) return null
  if (buffer[offset] !== 0xff || (buffer[offset + 1] & 0xe0) !== 0xe0) return null

  const versionBits = (buffer[offset + 1] >> 3) & 0x03
  const layerBits = (buffer[offset + 1] >> 1) & 0x03
  if (versionBits === 1 || layerBits !== 1) return null

  const bitrateIndex = (buffer[offset + 2] >> 4) & 0x0f
  const sampleIndex = (buffer[offset + 2] >> 2) & 0x03
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return null

  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5
  const bitrates = version === 1 ? MPEG1_LAYER3_BITRATES : MPEG2_LAYER3_BITRATES
  const bitrate = bitrates[bitrateIndex]
  const sampleRate = MPEG_SAMPLE_RATES[version][sampleIndex]
  const padding = (buffer[offset + 2] >> 1) & 1
  const frameSize = Math.floor(((version === 1 ? 144000 : 72000) * bitrate) / sampleRate) + padding

  if (frameSize < 4 || offset + frameSize > limit) return null
  return { frameSize }
}

// Un solo sync no alcanza: tiene que haber otro header valido justo despues
// del frame y, si sigue la cadena, se devuelve donde termina el stream.
function mpegStreamEnd(buffer, start, limit) {
  const first = mpegFrame(buffer, start, limit)
  if (!first) return null
  if (!mpegFrame(buffer, start + first.frameSize, limit)) return null

  let offset = start
  while (offset < limit) {
    const frame = mpegFrame(buffer, offset, limit)
    if (!frame) break
    offset += frame.frameSize
  }

  return offset > start ? offset : null
}

function id3End(buffer, index, limit) {
  if (index + 10 > limit) return null

  const major = buffer[index + 3]
  const revision = buffer[index + 4]
  if (major < 2 || major > 4 || revision === 0xff) return null

  const sizeBytes = buffer.subarray(index + 6, index + 10)
  if ([...sizeBytes].some((byte) => byte & 0x80)) return null

  const size =
    (sizeBytes[0] << 21) | (sizeBytes[1] << 14) | (sizeBytes[2] << 7) | sizeBytes[3]
  const footer = (buffer[index + 5] & 0x10) ? 10 : 0
  const tagEnd = index + 10 + size + footer
  if (tagEnd > limit) return null

  // Si despues del tag vienen frames MP3, el audio termina con ellos; si no,
  // solo se acepta el tag para no saltarse un Ogg que venga mas adelante.
  return mpegStreamEnd(buffer, tagEnd, limit) || tagEnd
}

function audioAt(buffer, index, regionStart, limit) {
  if (index + 4 <= limit) {
    const fourCC = ascii(buffer, index, index + 4)

    if (fourCC === 'OggS') {
      return {
        format: 'ogg',
        start: index,
        end: oggStreamEnd(buffer, index, limit) || limit,
      }
    }

    if (fourCC === 'RIFF' && index + 12 <= limit && ascii(buffer, index + 8, index + 12) === 'WAVE') {
      const size = buffer.readUInt32LE(index + 4)
      const declared = index + 8 + size
      return {
        format: 'wav',
        start: index,
        end: declared > index + 12 && declared <= limit ? declared : limit,
      }
    }

    if (fourCC === 'ftyp' && index - 4 >= regionStart) {
      const start = index - 4
      const size = buffer.readUInt32BE(start)
      return {
        format: 'mp4',
        start,
        end: size >= 8 && start + size <= limit ? start + size : limit,
      }
    }
  }

  if (index + 3 <= limit && ascii(buffer, index, index + 3) === 'ID3') {
    const end = id3End(buffer, index, limit)
    if (end) return { format: 'mp3', start: index, end }
  }

  if (index + 1 < limit && buffer[index] === 0xff) {
    const end = mpegStreamEnd(buffer, index, limit)
    if (end) return { format: 'mp3', start: index, end }
  }

  return null
}

function candidateKey(candidate) {
  return `${candidate.format}:${candidate.bytes.length}:${candidate.bytes.subarray(0, 24).toString('hex')}`
}

function collectAudio(buffer, start, end, source, results, seen) {
  let index = start

  while (index < end) {
    const found = audioAt(buffer, index, start, end)
    if (!found) {
      index += 1
      continue
    }

    const bytes = Buffer.from(buffer.subarray(found.start, found.end))
    const candidate = { ...found, bytes, source }
    const key = candidateKey(candidate)

    if (!seen.has(key)) {
      seen.add(key)
      results.push(candidate)
    }

    // Un falso MP3 no debe saltarse un Ogg real que venga despues dentro del
    // mismo tramo: en ese caso se sigue escaneando byte a byte.
    const nextOgg = found.format === 'mp3' ? buffer.indexOf('OggS', found.start + 1) : -1
    const keepsScanning = nextOgg >= 0 && nextOgg < found.end
    index = keepsScanning ? found.start + 1 : Math.max(found.start + 1, found.end)
  }
}

function base64Buffers(text) {
  const decoded = []

  const push = (value) => {
    const cleaned = String(value).replace(/\s+/g, '')
    if (cleaned.length < 24 || cleaned.length % 4 === 1) return

    const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4)
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) return

    try {
      const buffer = Buffer.from(padded, 'base64')
      if (buffer.length >= 16) decoded.push(buffer)
    } catch {
      // Una cadena que parece Base64 pero no lo es se ignora.
    }
  }

  for (const match of text.matchAll(/[A-Za-z0-9+/]{24,}={0,2}/g)) push(match[0])

  // Base64 partido en varias lineas (EXIF/XMP suele envolver a 76 columnas).
  let run = ''
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (/^[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length >= 20) {
      run += trimmed
    } else {
      if (run) push(run)
      run = ''
    }
  }
  if (run) push(run)

  return decoded
}

// Zonas del WebP donde si puede vivir audio: todo menos los chunks de imagen.
// Incluye EXIF/XMP, chunks propietarios y lo anexado despues del RIFF.
function allowedWebpRegions(buffer, chunks) {
  const isWebp =
    buffer.length >= 12 &&
    ascii(buffer, 0, 4) === 'RIFF' &&
    ascii(buffer, 8, 12) === 'WEBP'

  if (!isWebp) return [[0, buffer.length]]

  const blocked = chunks
    .filter((chunk) => IMAGE_CHUNKS.has(chunk.fourCC))
    // Se bloquea el chunk completo: FourCC + tamano + payload.
    .map((chunk) => [Math.max(12, chunk.start - 8), chunk.end])
    .sort((a, b) => a[0] - b[0])

  const regions = []
  let cursor = 12

  for (const [start, end] of blocked) {
    if (start > cursor) regions.push([cursor, Math.min(start, buffer.length)])
    cursor = Math.max(cursor, end)
  }
  if (cursor < buffer.length) regions.push([cursor, buffer.length])

  return regions.filter(([start, end]) => end > start)
}

// Busca audio incrustado en un WebP: dentro de los chunks RIFF (binario o
// Base64 en EXIF/XMP) y tambien anexado despues del RIFF.
export function findEmbeddedStickerAudio(webp) {
  if (!webp || typeof webp.length !== 'number' || webp.length === 0) return []

  const buffer = Buffer.isBuffer(webp) ? webp : Buffer.from(webp)
  const results = []
  const seen = new Set()
  const chunks = riffChunks(buffer)

  for (const [start, end] of allowedWebpRegions(buffer, chunks)) {
    collectAudio(buffer, start, end, 'webp', results, seen)
  }

  for (const chunk of chunks) {
    if (!TEXT_CHUNKS.has(chunk.fourCC)) continue

    const text = ascii(buffer, chunk.start, chunk.end)
    for (const decoded of base64Buffers(text)) {
      collectAudio(decoded, 0, decoded.length, `base64:${chunk.fourCC}`, results, seen)
    }
  }

  return results
}

export function extractEmbeddedStickerAudio(webp) {
  return findEmbeddedStickerAudio(webp)[0] || null
}

// Un sound sticker puede traer el audio en StickerMessage.26 (los que crea
// .ss). Si no, el audio puede venir incrustado dentro del propio WebP.
export function stickerAudioTarget(media) {
  if (media?.kind !== 'sticker') return null

  const audio = media.target?.message?.stickerMessage?.audioMessage
  if (!audio) return null

  return { key: media.target?.key, message: { audioMessage: audio } }
}

// Mensajes de error del comando. Se exporta para poder probarlos sin FFmpeg.
export function mp3ErrorMessage(error) {
  if (error?.code === 'NO_AUDIO') return NO_AUDIO_MESSAGE
  if (error?.code === 'EMPTY_OUTPUT') return 'El audio salió vacío. Prueba con otro video o audio.'
  if (error?.code === 'TIMEOUT') return 'La conversión tardó demasiado. Prueba con un video más corto.'
  if (error?.code === 'SPAWN_FAILED') {
    return 'No encuentro FFmpeg en el servidor, así que no puedo convertir el audio. Avisa al creador.'
  }
  return 'No pude extraer el audio. Prueba con otro archivo.'
}

export default {
  name: 'mp3',
  aliases: ['tomp3', 'extractaudio'],
  usage: '.mp3 [nombre]',
  description:
    'Extrae el audio puro de un video, sticker con sonido, nota de voz o audio citado/adjunto y lo envía como MP3 descargable. ' +
    'En los sound stickers usa el audio embebido de WhatsApp o el que venga dentro del WebP. ' +
    'Úsalo cuando pidan "extrae el audio de este video", "pásalo a mp3", "saca el sonido de este sticker" o ' +
    '"convierte este video a audio". Si el archivo no tiene pista de audio (sticker estático o video mudo) avisa en vez de inventar. ' +
    'Nombre opcional: .mp3 mi rola.',

  async run(ctx) {
    const media = resolveMp3Media(ctx.message?.message)
    const usable = media && (media.kind === 'video' || media.kind === 'audio' || media.kind === 'sticker')

    if (!usable) {
      const armed = armPendingMp3(ctx.message, ctx.argsText)
      await ctx.reply(armed ? MP3_WAIT_MEDIA_MESSAGE : GUIDE)
      return
    }

    const audioTarget = stickerAudioTarget(media)
    const needsWebpAudio = media.kind === 'sticker' && !audioTarget
    let sources

    if (needsWebpAudio) {
      const sticker = media.target?.message?.stickerMessage
      if (!sticker?.url && !sticker?.directPath) {
        await ctx.reply(STICKER_NO_AUDIO_MESSAGE)
        return
      }

      let webp
      try {
        webp = await downloadMedia(media.target)
      } catch (error) {
        console.log(`[ERROR] No pude descargar el sticker para .mp3: ${error.message}`)
        await ctx.reply('No pude descargar ese archivo. Intenta de nuevo.')
        return
      }

      sources = findEmbeddedStickerAudio(webp)
      if (!sources.length) {
        await ctx.reply(STICKER_NO_AUDIO_MESSAGE)
        return
      }
    } else {
      let source
      try {
        source = await downloadMedia(audioTarget || media.target)
      } catch (error) {
        console.log(`[ERROR] No pude descargar el media para .mp3: ${error.message}`)
        await ctx.reply('No pude descargar ese archivo. Intenta de nuevo.')
        return
      }

      sources = [{ bytes: source, format: 'media' }]
    }

    fs.mkdirSync(config.paths.temp, { recursive: true })
    const dir = fs.mkdtempSync(path.join(config.paths.temp, 'mp3-'))

    try {
      let result = null
      let lastError = null

      for (const [index, track] of sources.entries()) {
        const inputPath = path.join(dir, `input-${index}.${track.format || 'bin'}`)
        const outputPath = path.join(dir, `output-${index}.mp3`)
        fs.writeFileSync(inputPath, track.bytes)

        try {
          result = await extractAudioTrack(inputPath, outputPath)
          break
        } catch (error) {
          lastError = error
          // Un candidato que no era audio (falso positivo) no cancela la
          // busqueda: solo se corta si FFmpeg ni siquiera puede ejecutarse.
          if (error.code === 'SPAWN_FAILED' || error.code === 'TIMEOUT') break
        }
      }

      if (!result) {
        console.log(
          `[ERROR] Fallo .mp3 (${lastError?.code || 'SIN_CODIGO'}): ${lastError?.message || 'sin audio'}`,
        )
        const noUsableAudio = ['NO_AUDIO', 'FFMPEG_FAILED', 'EMPTY_OUTPUT'].includes(lastError?.code)
        await ctx.reply(
          noUsableAudio && media.kind === 'sticker'
            ? STICKER_NO_AUDIO_MESSAGE
            : mp3ErrorMessage(lastError),
        )
        return
      }

      const audio = fs.readFileSync(result.outputPath)
      const fileName = audioFileName(ctx.argsText)

      try {
        await ctx.send({
          audio,
          mimetype: 'audio/mpeg',
          fileName,
          ptt: false,
          ...(result.seconds > 0 ? { seconds: Math.round(result.seconds) } : {}),
        })
      } catch (error) {
        console.log(`[ERROR] No pude enviar el audio .mp3: ${error.message}`)
        await ctx.reply('Extraje el audio pero WhatsApp no me dejó enviarlo. Intenta de nuevo.')
      }
    } finally {
      removeTempDir(dir)
    }
  },
}
