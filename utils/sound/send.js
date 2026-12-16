import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
} from '@whiskeysockets/baileys'
import { rememberSent, sendTracked } from '../outgoing.js'
import { perfStage } from '../perf.js'
import { patchSoundStickerProto } from './proto.js'

export async function sendSoundSticker(sock, jid, parts, options = {}) {
  const { quoted } = options
  const sendOptions = quoted ? { quoted } : undefined

  if (!parts.audio || parts.audio.length === 0) {
    return sendTracked(
      sock,
      jid,
      {
        sticker: parts.sticker,
        isAnimated: Boolean(parts.isAnimated),
        width: parts.width,
        height: parts.height,
      },
      sendOptions,
    )
  }

  patchSoundStickerProto()

  const upload = { upload: sock.waUploadToServer }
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

  await perfStage('send.relay', () =>
    sock.relayMessage(jid, message.message, { messageId: message.key.id }),
  )
  rememberSent(message)

  return message
}
