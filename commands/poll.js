import { randomBytes } from 'node:crypto'
import config from '../config.js'
import { extractMessageSecret, rememberMessage } from '../utils/message-store.js'
import { createPoll, maxPollOptions, setPollMessageId, setPollSecret } from '../utils/polls.js'

export default {
  name: 'poll',
  usage: '.poll <pregunta> | <opción1> | <opción2> ...',
  description:
    'Crea una encuesta nativa y seleccionable de WhatsApp con entre 2 y 12 opciones ' +
    '(config.polls.maxOptions manda si es menor). Se cierra sola según config.polls.ttlMs.',

  async run(ctx) {
    if (config.polls?.enabled === false) {
      await ctx.reply('Las encuestas están desactivadas en este bot.')
      return
    }

    const input = String(ctx.argsText || '').trim()
    const parts = input
      .split(/\s*\|\s*|\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length < 3) {
      await ctx.reply('Necesito una pregunta y al menos 2 opciones. Ejemplo: .poll ¿Vamos el sábado? | Sí | No')
      return
    }

    const [question, ...rawOptions] = parts
    const seen = new Set()
    const options = []
    for (const option of rawOptions) {
      const key = option.toLocaleLowerCase('es')
      if (seen.has(key)) continue
      seen.add(key)
      options.push(option)
    }
    if (options.length < 2) {
      await ctx.reply('Las opciones deben ser distintas y haber al menos 2.')
      return
    }

    const max = maxPollOptions()
    if (options.length > max) {
      await ctx.reply(`Máximo ${max} opciones por encuesta.`)
      return
    }

    const ttl = Math.max(60 * 1000, Number(config.polls?.ttlMs) || 24 * 60 * 60 * 1000)
    const result = createPoll({
      chat: ctx.jid,
      creator: ctx.message?.key?.participant || ctx.jid,
      question,
      options,
      closesAt: Date.now() + ttl,
    })

    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }

    // Encuesta nativa oficial de WhatsApp. messageSecret permite descifrar los
    // votos más adelante; Baileys lo mete en messageContextInfo al enviar.
    const messageSecret = randomBytes(32)
    const content = {
      poll: {
        name: question,
        values: options,
        selectableCount: 1,
        messageSecret,
      },
    }

    const sentMsg =
      typeof ctx.send === 'function'
        ? await ctx.send(content)
        : await ctx.sock?.sendMessage?.(ctx.jid, content, { quoted: ctx.message })

    const messageId = sentMsg?.key?.id
    const captured = !messageId || String(messageId).startsWith('captured-')

    if (messageId) rememberMessage(sentMsg)

    if (!captured) {
      // El secreto que realmente viajó en el mensaje manda: Baileys pudo
      // ajustarlo al construir el poll. El generado queda como respaldo.
      const sentSecret = extractMessageSecret(sentMsg?.message) || messageSecret
      setPollMessageId(result.id, messageId)
      setPollSecret(messageId, sentSecret)
    }
  },
}
