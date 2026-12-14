import { groupRules } from '../utils/groups.js'

export default {
  name: 'rules',
  usage: '.rules',
  description: 'Muestra las reglas del grupo.',

  async run(ctx) {
    const rules = groupRules(ctx.jid)

    if (!rules) {
      await ctx.reply('Este grupo todavía no tiene reglas configuradas.')
      return
    }

    await ctx.reply(`📜 *REGLAS DEL GRUPO*\n\n${rules}`)
  },
}
