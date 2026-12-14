import { buildAnimatedSticker, sendSoundSticker } from '../utils/soundsticker.js'
import {
  MAX_VIDEO_BYTES,
  downloadTikTokVideo,
  extractTikTokUrl,
} from '../utils/tiktok.js'

export default {
  name: 'tiktok',
  usage: '.tiktok <enlace> [sticker]',
  description:
    'Descarga un video de TikTok. args: el enlace. Agrega la palabra "sticker" en args para convertirlo a sticker.',

  async run(ctx) {
    const url = extractTikTokUrl(ctx.argsText)

    if (!url) {
      await ctx.reply(
        'Pega un enlace de TikTok. Ejemplo: .tiktok https://vm.tiktok.com/...',
      )
      return
    }

    const asSticker = /\bsticker\b/i.test(ctx.argsText)

    let buffer
    try {
      buffer = await downloadTikTokVideo(url)
    } catch (error) {
      if (error.code === 'BAD_URL') {
        await ctx.reply('Ese enlace no parece ser de TikTok.')
        return
      }

      if (error.code === 'TOO_LARGE') {
        const maxMb = Math.round(MAX_VIDEO_BYTES / (1024 * 1024))
        await ctx.reply(`El video supera los ${maxMb} MB y no lo puedo enviar.`)
        return
      }

      console.log(`[ERROR] No pude descargar el TikTok: ${error.message}`)
      await ctx.reply(
        'No pude descargar el video de TikTok. Revisa el enlace o actualiza yt-dlp con "yt-dlp -U".',
      )
      return
    }

    if (!asSticker) {
      await ctx.send({ video: buffer, mimetype: 'video/mp4' })
      return
    }

    let sticker
    try {
      sticker = await buildAnimatedSticker(buffer)
    } catch (error) {
      console.log(`[ERROR] No pude crear el sticker de TikTok: ${error.message}`)
      await ctx.reply('No pude crear el sticker del video de TikTok.')
      return
    }

    await sendSoundSticker(ctx.sock, ctx.jid, sticker)
  },
}
