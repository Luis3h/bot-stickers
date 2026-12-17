import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
} from '@whiskeysockets/baileys'
import { rememberSent, sendTracked } from '../outgoing.js'
import { perfStage } from '../perf.js'
import { patchSoundStickerProto } from './proto.js'

export async function sendSoundSticker(sock, jid, parts, options = {}) {
  const { quoted, contextInfo, command } = options
  const sendOptions = {
    ...(quoted ? { quoted } : {}),
    ...(command ? { command } : {}),
  }

  if (!parts.audio || parts.audio.length === 0) {
    const content = {
      sticker: parts.sticker,
      isAnimated: Boolean(parts.isAnimated),
      width: parts.width,
      height: parts.height,
    }
    if (contextInfo) content.contextInfo = contextInfo

    return sendTracked(sock, jid, content, sendOptions)
  }

  patchSoundStickerProto()

  // En canales (newsletter) prepareWAMessageMedia sube el archivo sin cifrar y
  // devuelve un handle de media; por eso necesita el JID de destino.
  const upload = { upload: sock.waUploadToServer, jid }
  const [stickerMedia, audioMedia] = await perfStage('send.upload', () =>
    Promise.all([
      prepareWAMessageMedia(
        {
          sticker: parts.sticker,
          isAnimated: Boolean(parts.isAnimated),
          width: parts.width,
          height: parts.height,
        },
        upload,
      ),
      prepareWAMessageMedia(
        {
          audio: parts.audio,
          mimetype: 'audio/ogg; codecs=opus',
          ptt: false,
          seconds: parts.seconds,
        },
        upload,
      ),
    ]),
  )

  // La cita se agrega al mensaje antes del relay (el archivo ya se subio con
  // prepareWAMessageMedia), asi el contextInfo viaja con el sticker.
  const message = generateWAMessageFromContent(
    jid,
    { stickerMessage: stickerMedia.stickerMessage },
    { userJid: sock.user?.id, quoted },
  )

  message.message.stickerMessage.audioMessage = audioMedia.audioMessage

  if (contextInfo) {
    message.message.stickerMessage.contextInfo = {
      ...(message.message.stickerMessage.contextInfo || {}),
      ...contextInfo,
    }
  }

  await perfStage('send.relay', () =>
    sock.relayMessage(jid, message.message, { messageId: message.key.id }),
  )
  rememberSent(message)

  return message
}
