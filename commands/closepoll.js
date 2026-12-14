import { closePoll, getPoll, openPolls, pollResults } from '../utils/polls.js'

export default {
  name: 'cerrarpoll',
  usage: '.cerrarpoll [id]',
  description: 'Cierra la última encuesta abierta del chat (o la del id indicado) y publica los resultados.',

  async run(ctx) {
    const input = String(ctx.argsText || '').trim()
    let id

    if (input) {
      if (!/^\d+$/.test(input)) {
        await ctx.reply('Pon un id numérico. Ejemplo: .cerrarpoll 4')
        return
      }
      id = Number(input)
      const poll = getPoll(id)
      if (!poll || poll.chat !== ctx.jid) {
        await ctx.reply('No encontré esa encuesta en este chat.')
        return
      }
    } else {
      const open = openPolls().filter((poll) => poll.chat === ctx.jid)
      if (!open.length) {
        await ctx.reply('No hay encuestas abiertas en este chat.')
        return
      }
      id = open[0].id
    }

    const closed = closePoll(id)
    if (!closed.ok) {
      await ctx.reply(closed.error)
      return
    }

    const results = pollResults(id)
    await ctx.send({ text: results?.text || `Encuesta #${id} cerrada.` })
  },
}
