import { setGroupRules } from '../utils/groups.js'
import { extractText, getQuotedMessage } from '../utils/media.js'
import { memberInfo } from '../utils/roles.js'

export default {
  name: 'setrules',
  usage: '.setrules <texto>',
  description:
    'Cambia las reglas del grupo (solo owner o admins). ' +
    'Pasa en args el texto completo de las nuevas reglas, numeradas y con saltos de linea. ' +
    'Si el usuario responde a un mensaje con las reglas, puedes llamarla sin args.',

  async run(ctx) {
    const info = await memberInfo(ctx.sock, ctx.message)

    if (!info.isGroup) {
      await ctx.reply('Las reglas solo aplican a grupos.')
      return
    }

    if (!info.isOwner && !info.isAdmin) {
      await ctx.reply('Solo el owner o un admin del grupo puede cambiar las reglas.')
      return
    }

    const quoted = getQuotedMessage(ctx.message)
    const quotedText = extractText(quoted?.message || null).trim()
    const text = String(ctx.argsText || '').trim() || quotedText

    if (!text) {
      await ctx.reply(
        'Mándame las reglas nuevas. Ejemplo: *@pixelbot cambia las reglas a: 1. Respeta a todos...* ' +
          'o responde a un mensaje con las reglas.',
      )
      return
    }

    const result = setGroupRules(info.jid, text)

    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }

    await ctx.reply('✅ Listo, actualicé las reglas del grupo.')
  },
}
