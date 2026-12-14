import { listStickers } from '../utils/storage.js'

export default {
  name: 'list',
  usage: '.list',
  description: 'Lista los stickers guardados.',

  async run(ctx) {
    const names = listStickers()

    if (names.length === 0) {
      await ctx.send({ text: 'No hay stickers guardados.' })
      return
    }

    const lines = names.map((name, index) => `${index + 1}. ${name}`)
    const text = [`Stickers guardados (${names.length}):`, ...lines].join('\n')

    await ctx.send({ text })
  },
}
