import { downloadMedia, resolveMedia } from '../utils/media.js'
import { createStickerMedia } from '../utils/stickers.js'
import { sendBotSticker } from '../utils/channel.js'
import { extractFirstFrame } from '../utils/ffmpeg.js'

export default {
  name: 's',
  usage: '.s',
  description: 'Convierte una imagen o video adjunto o citado en sticker (sin sonido).',

  async run(ctx) {
    const media = resolveMedia(ctx.message.message)

    if (!media || (media.kind !== 'image' && media.kind !== 'video')) {
      await ctx.reply(
        'No encontre una imagen o video. Adjunta uno con .s o responde .s a uno.',
      )
      return
    }

    let buffer
    try {
      buffer = await downloadMedia(media.target)
    } catch (error) {
      console.log(`[ERROR] No pude descargar el media: ${error.message}`)
      await ctx.reply('No pude descargar la imagen o el video. Intenta de nuevo.')
      return
    }

    let image = buffer

    if (media.kind === 'video') {
      try {
        image = await extractFirstFrame(buffer)
      } catch (error) {
        console.log(`[ERROR] No pude extraer el primer fotograma: ${error.message}`)
        await ctx.reply('No pude extraer un fotograma del video. Prueba con otro.')
        return
      }
    }

    let sticker
    try {
      sticker = await createStickerMedia(image)
    } catch (error) {
      console.log(`[ERROR] No pude crear el sticker: ${error.message}`)
      await ctx.reply('No pude crear el sticker. Prueba con otra imagen o video.')
      return
    }

    await sendBotSticker(ctx, sticker)
  },
}
