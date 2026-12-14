import { getPaused, setPaused } from '../utils/memory.js'
import { isCreatorMessage } from '../utils/roles.js'

const DENIED = 'Ese comando es solo de mi creador.'

export default {
  name: 'pausa',
  description: 'Pausa al bot: deja de responder en el grupo (solo el creador).',
  usage: '.pausa',
  ai: false,

  async run(ctx) {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) {
      await ctx.reply(DENIED)
      return
    }

    if (getPaused()) {
      await ctx.reply('Ya estaba pausado.')
      return
    }

    setPaused(true)
    await ctx.reply('⏸️ Pausado. No respondo hasta que escribas *.reanuda*.')
  },
}
