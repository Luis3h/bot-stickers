import { deleteSticker } from '../utils/storage.js'

export default {
  name: 'del',
  usage: '.del <nombre>',
  description:
    'Borra un sticker GUARDADO del bot por su nombre exacto. Usalo solo si el usuario pide borrar ' +
    'un sticker guardado; nunca para "borra X" cuando X es otra cosa. args: nombre.',

  async run(ctx) {
    if (!ctx.argsText) {
      await ctx.reply('Escribe el nombre del sticker a borrar. Ejemplo: .del gato')
      return
    }

    const result = deleteSticker(ctx.argsText)

    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }

    await ctx.send({ text: `Sticker "${result.name}" eliminado.` })
  },
}
