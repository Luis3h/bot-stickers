import config from '../config.js'
import { extractText, getQuotedMessage } from '../utils/media.js'
import { synthesizeSpeech } from '../utils/tts.js'

function parseVoiceAndText(argsText) {
  let voice = ''
  const words = []

  for (const token of String(argsText || '').trim().split(/\s+/).filter(Boolean)) {
    const match = token.match(/^(?:voz|voice)[=:](.+)$/i)
    if (match) voice = match[1].trim()
    else words.push(token)
  }

  return { voice, text: words.join(' ').trim() }
}

export default {
  name: 'tts',
  usage: '.tts <texto> (o .tts voz=<id> <texto>)',
  description:
    'Convierte texto en una nota de voz y la envía al chat. ' +
    'args: el texto que debe decir; si falta, se lee el mensaje citado. ' +
    'Opcionalmente empieza con voz=<id> para elegir otra voz (por ejemplo voz=es-MX-JorgeNeural). ' +
    'No necesita API key: usa edge-tts y, si falla, un respaldo con Gemini.',

  async run(ctx) {
    const tts = config.tts || {}
    if (tts.enabled === false) {
      await ctx.reply('La generación de voz está desactivada.')
      return
    }

    const parsed = parseVoiceAndText(ctx.argsText)
    let text = parsed.text

    if (!text) {
      const quoted = getQuotedMessage(ctx.message?.message)
      text = extractText(quoted?.message || null).trim()
    }

    if (!text) {
      await ctx.reply('Escribe el texto que quieres que diga o responde a un mensaje. Ejemplo: .tts hola, soy PixelBot')
      return
    }

    try {
      const { audio, seconds, source } = await synthesizeSpeech(
        text,
        parsed.voice ? { voice: parsed.voice } : {},
      )

      await ctx.send({
        audio,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: tts.ptt !== false,
        ...(seconds > 0 ? { seconds } : {}),
      })

      if (source === 'gemini') console.log(`[TTS] ${ctx.jid}: voz generada con el respaldo de Gemini`)
    } catch (error) {
      if (error?.tts) {
        await ctx.reply(error.message)
        return
      }

      console.log(`[ERROR] Fallo .tts: ${error.message}`)
      await ctx.reply('No pude generar la voz. Intenta de nuevo.')
    }
  },
}
