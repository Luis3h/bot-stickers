import { sendWelcome } from '../utils/groups.js'
import { botJids, findParticipant, memberInfo, sameJid } from '../utils/roles.js'
import { cleanTarget, findByText, mentionedJids, quotedParticipant } from './kick.js'

// Prioriza a quien mencionan (o a quien se responde el mensaje). Si no hay
// mencion, intenta resolver el nombre/numero que llega en args. El remitente
// solo se usa como prueba cuando el usuario pide ver la bienvenida sin objetivo.
function resolveParticipants(sock, info, message, argsText) {
  const bots = botJids(sock)
  const isBot = (jid) => bots.some((bot) => sameJid(bot, jid))
  const targets = []
  // Mencionar al bot para pedirle la bienvenida no cuenta como mencionar a un objetivo.
  const mentions = mentionedJids(message).filter((jid) => !isBot(jid))
  const quotedRaw = quotedParticipant(message)
  const quoted = quotedRaw && !isBot(quotedRaw) ? quotedRaw : ''

  const add = (participant) => {
    if (!participant || isBot(participant.id)) return
    if (!targets.some((item) => sameJid(item.id, participant.id))) targets.push(participant)
  }

  for (const jid of mentions) {
    add(findParticipant(info.metadata, jid))
  }

  if (quoted) add(findParticipant(info.metadata, quoted))

  // Si llega "la bienvenida a Juan" desde la IA, se queda solo el objetivo.
  const cleaned = cleanTarget(argsText)
    .replace(/^(?:la\s+|el\s+)?bienvenida(?:\s+(?:a|al|para)\s+)?/i, '')
    .trim()
  if (cleaned) {
    const byName = findByText(info.metadata, cleaned)
    if (byName.length === 1) add(byName[0])
  }

  return { targets, hasMention: mentions.length > 0 || Boolean(quoted) }
}

// La IA veía frases como "BIENVENIDO A LA PATRIA MILAGRO" y llamaba sola a esta
// herramienta. Solo cuenta una petición explícita de ver/mostrar/dar la bienvenida.
function hasExplicitWelcomeRequest(text) {
  const value = String(text || '')
    .trim()
    .replace(/[.!?¡¿]+$/g, '')
    .trim()

  return /^(?:@[\w.-]+(?:\s+[\w.-]+)?\s+)?(?:(?:dame|dale|da|mu[eé]stra(?:me)?|ver|pon|env[ií]a(?:me)?|manda(?:me)?|ens[eé]ña(?:me)?)\s+)?(?:la\s+|el\s+)?bienvenida(?:\s+(?:a|al|para)\s+.+)?$/i.test(
    value,
  )
}

export default {
  name: 'bienvenida',
  usage: '.bienvenida [@persona]',
  description:
    'Muestra cómo se ve la bienvenida del grupo. Úsala cuando digan "dame la bienvenida", "muéstrame la bienvenida" ' +
    'o "dale la bienvenida a @persona". Si mencionan a alguien o responde a su mensaje, envíala dirigida a esa persona; ' +
    'si no hay objetivo, muéstrala como prueba para quien la pide. Pasa en args el nombre o la mención cuando la haya. ' +
    'Nunca uses kick, add ni promote para pedir la bienvenida.',

  async run(ctx) {
    if (!ctx.viaAI) {
      await ctx.reply('Pídemelo hablando: *@pixelbot muéstrame la bienvenida*.')
      return
    }

    if (!hasExplicitWelcomeRequest(ctx.text || ctx.argsText)) {
      await ctx.reply(
        'No ejecuté .bienvenida: el mensaje no pide ver la bienvenida de forma explícita. Responde como charla normal.',
      )
      return
    }

    const info = await memberInfo(ctx.sock, ctx.message)

    if (!info.isGroup) {
      await ctx.reply('La bienvenida solo funciona en grupos.')
      return
    }

    if (!info.isOwner && !info.isAdmin) {
      await ctx.reply('Solo el owner o un admin puede probar la bienvenida.')
      return
    }

    const { targets, hasMention } = resolveParticipants(ctx.sock, info, ctx.message, ctx.argsText)

    if (hasMention && !targets.length) {
      await ctx.reply('No encontré a esa persona en el grupo. Menciónala con @ para darle la bienvenida.')
      return
    }

    const participants = targets.length ? targets : [info.participant || { id: info.sender }]
    await sendWelcome(ctx.sock, info.jid, participants)
  },
}
