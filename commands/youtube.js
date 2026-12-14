import {
  MAX_VIDEO_BYTES,
  downloadYouTubeVideo,
  extractYouTubeUrl,
} from '../utils/youtube.js'

export default {
  name: 'youtube',
  usage: '.youtube <enlace>',
  description: 'Descarga un video de YouTube con sonido. args: enlace.',

  async run(ctx) {
    const url = extractYouTubeUrl(ctx.argsText)

    if (!url) {
      await ctx.reply(
        'Pega un enlace de YouTube. Ejemplo: .youtube https://youtu.be/...',
      )
      return
    }

    let buffer
    try {
      buffer = await downloadYouTubeVideo(url)
    } catch (error) {
      if (error.code === 'BAD_URL') {
        await ctx.reply('Ese enlace no parece ser de YouTube.')
        return
      }

      if (error.code === 'TOO_LARGE') {
        const maxMb = Math.round(MAX_VIDEO_BYTES / (1024 * 1024))
        await ctx.reply(`El video supera los ${maxMb} MB y no lo puedo enviar.`)
        return
      }

      console.log(`[ERROR] No pude descargar el video de YouTube: ${error.message}`)
      await ctx.reply(
        'No pude descargar el video de YouTube. Revisa el enlace o actualiza yt-dlp con "yt-dlp -U".',
      )
      return
    }

    await ctx.send({ video: buffer, mimetype: 'video/mp4' })
  },
}
