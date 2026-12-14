import { resetStyleProfile } from '../utils/style.js'
import { isCreatorMessage } from '../utils/roles.js'

const DENIED = 'Ese comando es solo de mi creador.'

export default {
  name: 'reset',
  description: 'Reinicia el estilo aprendido del chat (solo el creador).',
  usage: '.reset',
  ai: false,

  async run(ctx) {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) {
      await ctx.reply(DENIED)
      return
    }
    resetStyleProfile()
    await ctx.reply('✅ Listo, reinicié el estilo aprendido. Voy a empezar a aprender de nuevo con lo que escriban.')
  },
}
