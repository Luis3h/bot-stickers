import { downloadMedia, resolveMedia } from '../utils/media.js'
import { createStickerMedia } from '../utils/stickers.js'
import { sendBotSticker } from '../utils/channel.js'
import { extractFirstFrame } from '../utils/ffmpeg.js'
import { detectStickerRegion } from '../utils/stickerregion.js'
import { parseNoCrop } from '../utils/stickerargs.js'
import { perfEnabled } from '../utils/perf.js'

export default {
  name: 's',
  usage: '.s [-n]',
  description:
    'Convierte una imagen o video adjunto o citado en sticker (sin sonido). En capturas de pantalla recorta la zona del sticker; con -n convierte la imagen completa.',

  async run(ctx) {
    const { noCrop } = parseNoCrop(ctx.argsText)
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
    } else if (!noCrop) {
      // Captura de pantalla: se busca la zona del sticker dentro de la UI. Si no
      // hay una region confiable se usa la imagen completa, como siempre.
      try {
        const detected = await detectStickerRegion(image)

        if (detected) {
          image = detected.buffer
          if (perfEnabled()) {
            const { left, top, width, height, confidence, mode } = detected.region
            console.log(
              `[S] region detectada x=${left} y=${top} ${width}x${height} modo=${mode} confianza=${confidence}`,
            )
          }
        } else if (perfEnabled()) {
          console.log('[S] sin region de sticker clara: convierto la imagen completa')
        }
      } catch (error) {
        console.log(`[ERROR] No pude analizar la region del sticker: ${error.message}`)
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
