import { socketIsOpen } from '../utils/connection.js'
import { buildPhotoAudioVideo } from '../utils/ffmpeg.js'
import {
  describeErrorCause,
  downloadMedia,
  getQuotedMessage,
  resolveMedia,
} from '../utils/media.js'

function isAudio(message) {
  return Boolean(message?.audioMessage)
}

export default {
  name: 'fotoaudio',
  usage: '.fotoaudio',
  description: 'Crea un video con una foto adjunta + un audio citado.',

  async run(ctx) {
    const media = resolveMedia(ctx.message.message)

    if (!media || media.kind !== 'image') {
      await ctx.reply(
        'Adjunta una foto con el texto .fotoaudio y responde a un audio.',
      )
      return
    }

    const quoted = getQuotedMessage(ctx.message.message)

    if (!quoted || !isAudio(quoted.message)) {
      await ctx.reply(
        'Responde a un audio (nota de voz o musica) y adjunta la foto con el texto .fotoaudio.',
      )
      return
    }

    let image
    let audio
    try {
      ;[image, audio] = await Promise.all([
        downloadMedia(media.target, { label: 'foto de .fotoaudio' }),
        downloadMedia(quoted, { label: 'audio de .fotoaudio' }),
      ])
    } catch (error) {
      console.log(
        `[ERROR] No pude descargar la foto o el audio para .fotoaudio: ${error.message}${describeErrorCause(error)}`,
      )
      await ctx.reply('No pude descargar la foto o el audio. Intenta de nuevo.')
      return
    }

    let video
    try {
      video = await buildPhotoAudioVideo(image, audio)
    } catch (error) {
      if (error.code === 'NO_AUDIO') {
        await ctx.reply('Ese archivo no tiene audio, asi que no puedo crear el video.')
        return
      }

      if (error.code === 'NO_DURATION') {
        await ctx.reply('No pude leer la duracion del audio. Prueba con otro.')
        return
      }

      console.log(`[ERROR] No pude crear el video .fotoaudio: ${error.message}${describeErrorCause(error)}`)
      await ctx.reply('No pude crear el video con la foto y el audio. Intenta de nuevo.')
      return
    }

    try {
      await ctx.send({ video: video.buffer, mimetype: 'video/mp4' })
    } catch (error) {
      console.log(`[ERROR] No pude enviar el video .fotoaudio: ${error.message}${describeErrorCause(error)}`)
      // Si la conexión sigue caída, responder solo alargaría la espera.
      if (error.code === 'SOCKET_CLOSED' || !socketIsOpen()) return
      await ctx.reply('No pude enviar el video. Intenta de nuevo.')
    }
  },
}
