import sharp from 'sharp'
import { Exif } from 'wa-sticker-formatter'
import config from '../config.js'
import { readSticker } from '../utils/storage.js'

export default {
  name: 'get',
  usage: '.get <nombre>',
  description:
    'Envia un sticker GUARDADO del bot por su nombre exacto. Usalo solo si el usuario pide ' +
    'explicitamente un sticker guardado o si el nombre coincide con uno de la lista de stickers guardados. ' +
    'Nunca lo uses para "dame/dale X" cuando X es un premio, un objeto, una persona o una broma. args: nombre.',

  async run(ctx) {
    if (!ctx.argsText) {
      await ctx.reply('Escribe el nombre del sticker. Ejemplo: .get gato')
      return
    }

    const result = readSticker(ctx.argsText)

    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }

    let sticker
    try {
      const metadata = await sharp(result.buffer).metadata()
      const tagged = await new Exif({
        pack: config.pack,
        author: config.author,
      }).add(result.buffer)

      sticker = {
        sticker: tagged,
        isAnimated: (metadata.pages || 1) > 1,
        width: metadata.width,
        height: metadata.height,
      }
    } catch (error) {
      console.log(`[ERROR] No pude preparar el sticker "${result.name}": ${error.message}`)
      await ctx.reply(`No pude preparar el sticker "${result.name}".`)
      return
    }

    await ctx.send(sticker)
  },
}
