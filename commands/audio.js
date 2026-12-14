import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { hasAudioEffects, parseAudioArgs, processAudioWithEffects } from '../utils/audioEffects.js'
import { downloadMedia, resolveMedia } from '../utils/media.js'
import { removeTempDir } from '../utils/temp.js'

const GUIDE = [
  'Necesito un audio para trabajar. Cita una nota de voz, un audio o un video, o mandalo con .audio en el texto.',
  '',
  '*Efectos (en ingles, en cualquier orden):*',
  '• earrape / saturate / distort: lo satura al extremo',
  '• bass / bassboost: mas graves',
  '• echo / reverb: eco',
  '• reverse: al reves',
  '• chipmunk / high / pitch 1.4: voz de ardilla',
  '• deep / demon / low / pitch 0.75: voz grave',
  '• fast / speed 1.4: mas rapido',
  '• slow / speed 0.75: mas lento',
  '• pitch <0.5-2> / speed <0.5-2>: control fino',
  '',
  'Ej: .audio bass echo | .fx earrape | .voice chipmunk echo',
].join('\n')

export default {
  name: 'audio',
  aliases: ['fx', 'voice'],
  usage: '.audio <efectos>',
  description:
    'Aplica efectos a una nota de voz, audio o video citado/adjunto y lo devuelve como nota de voz. ' +
    'Efectos en inglés, en cualquier orden: earrape/saturate/distort, bass/bassboost, echo/reverb, reverse, ' +
    'chipmunk/high (pitch 1.4), deep/demon/low (pitch 0.75), fast (speed 1.4), slow (speed 0.75), ' +
    'pitch <0.5-2>, speed/tempo <0.5-2>. Sirve para saturar, distorsionar, poner voz de ardilla o grave, ' +
    'eco, graves, al revés, más rápido o más lento un audio. Ej: .audio bass echo.',

  async run(ctx) {
    const rawArgs = String(ctx.argsText || '').trim()
    const options = parseAudioArgs(rawArgs)
    const media = resolveMedia(ctx.message?.message)
    const usable = media && (media.kind === 'audio' || media.kind === 'video')

    if (!usable || !hasAudioEffects(options)) {
      await ctx.reply(GUIDE)
      return
    }

    let source
    try {
      source = await downloadMedia(media.target)
    } catch (error) {
      console.log(`[ERROR] No pude descargar el audio para .audio: ${error.message}`)
      await ctx.reply('No pude descargar ese audio. Intenta de nuevo.')
      return
    }

    fs.mkdirSync(config.paths.temp, { recursive: true })
    const dir = fs.mkdtempSync(path.join(config.paths.temp, 'audio-fx-'))

    try {
      const inputPath = path.join(dir, 'input')
      const outputPath = path.join(dir, 'output.ogg')
      fs.writeFileSync(inputPath, source)

      let result
      try {
        result = await processAudioWithEffects(inputPath, outputPath, rawArgs)
      } catch (error) {
        if (error.code === 'NO_EFFECTS') {
          await ctx.reply(GUIDE)
          return
        }

        console.log(`[ERROR] Fallo el audio .audio (${options.flags.join(' ')}): ${error.message}`)
        await ctx.reply('No pude procesar ese audio. Prueba con otro archivo o con menos efectos.')
        return
      }

      const audio = fs.readFileSync(result.outputPath)

      try {
        await ctx.send({
          audio,
          mimetype: 'audio/ogg; codecs=opus',
          ptt: true,
          ...(result.seconds > 0 ? { seconds: Math.round(result.seconds) } : {}),
        })
      } catch (error) {
        console.log(`[ERROR] No pude enviar el audio .audio: ${error.message}`)
        await ctx.reply('No pude enviar el audio procesado. Intenta de nuevo.')
      }
    } finally {
      removeTempDir(dir)
    }
  },
}
