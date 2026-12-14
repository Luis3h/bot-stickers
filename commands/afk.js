import { clearAfk, formatSince, getAfk, setAfkForMessage } from '../utils/afk.js'
import { senderJid } from '../utils/roles.js'

export default {
  name: 'afk',
  usage: '.afk [motivo] | .afk off',
  description: 'Te marca como AFK. Si te mencionan, PixelBot avisa. Se quita cuando vuelves a escribir.',
  aliases: ['afk'],

  async run(ctx) {
    const arg = String(ctx.argsText || '').trim()
    const sender = senderJid(ctx.message)
    if (!sender) {
      await ctx.reply('No pude identificar quién eres.')
      return
    }

    if (/^(off|no|ya|volver|regrese|regres[eé]|listo)$/i.test(arg)) {
      const prev = clearAfk(ctx.jid, sender)
      await ctx.reply(prev ? `Va, ${prev.name}, ya no estás AFK.` : 'No estabas AFK.')
      return
    }

    const entry = setAfkForMessage(ctx.message, arg || 'AFK')
    await ctx.reply(`${entry?.name || 'Listo'}, te puse AFK: ${entry?.reason || 'AFK'}. Cuando vuelvas a escribir te quito el modo.`)
  },
}
