import { getPaused, setPaused } from '../utils/memory.js'
import { isCreatorMessage } from '../utils/roles.js'

const DENIED = 'Ese comando es solo de mi creador.'

export default {
  name: 'reanuda',
  description: 'Reanuda al bot después de .pausa (solo el creador).',
  usage: '.reanuda',
  ai: false,

  async run(ctx) {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) {
      await ctx.reply(DENIED)
      return
    }

    if (!getPaused()) {
      await ctx.reply('No estaba pausado.')
      return
    }

    setPaused(false)
    await ctx.reply('▶️ Listo, vuelvo a responder.')
  },
}
