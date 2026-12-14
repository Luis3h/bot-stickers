import { downloadMedia, getQuotedMessage } from '../utils/media.js'
import { saveSticker } from '../utils/storage.js'

export default {
  name: 'save',
  usage: '.save <nombre>',
  description: 'Guarda el sticker citado con un nombre. args: nombre.',

  async run(ctx) {
    if (!ctx.argsText) {
      await ctx.reply('Escribe un nombre. Ejemplo: .save gato')
      return
    }

    const quoted = getQuotedMessage(ctx.message.message)

    if (!quoted?.message?.stickerMessage) {
      await ctx.reply('Responde a un sticker con .save <nombre>.')
      return
    }

    let buffer
    try {
      buffer = await downloadMedia(quoted)
    } catch (error) {
      console.log(`[ERROR] No pude descargar el sticker: ${error.message}`)
      await ctx.reply('No pude descargar el sticker. Intenta de nuevo.')
      return
    }

    const result = saveSticker(ctx.argsText, buffer)

    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }

    if (result.replaced) {
      await ctx.send({ text: `Sticker "${result.name}" reemplazado.` })
    } else {
      await ctx.send({ text: `Sticker "${result.name}" guardado.` })
    }
  },
}
