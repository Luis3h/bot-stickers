import { getContentType, normalizeMessageContent } from '@whiskeysockets/baileys'
import config from '../config.js'
import { hasStickerIntent } from '../utils/intent.js'
import { isOwnSent, responder } from '../utils/outgoing.js'
import {
  botJids,
  findParticipant,
  groupMetadata,
  invalidateGroup,
  isBotAdmin,
  memberInfo,
  participantName,
  sameJid,
  senderJid,
} from '../utils/roles.js'

const CONFIRM_WORDS = new Set([
  'si', 'sii', 'siii', 'sip', 'sipa', 'sisa', 'sisas', 'claro', 'dale', 'ok', 'okis', 'okey',
  'kay', 'hazlo', 'confirmo', 'confirmar', 'confirma', 'confirmado', 'yes', 'yep', 'yeah',
  'vale', 'bueno', 'listo', 'aja', 'ague', 'afirmativo', 'perfecto', 'genial',
  'sacalo', 'expulsalo', 'botelo', 'eliminalo',
  // Gestos positivos (emojis) tambien cuentan como "si".
  '👍', '👌', '✅', '🙌', '🤙', '👏', '💪', '❤️', '❤', '🙏',
])
const CANCEL_WORDS = new Set(['no', 'nop', 'nel', 'cancela', 'cancelar', 'espera', 'dejalo', 'mejor no'])

// Frases afirmativas de mas de una palabra (se comparan ya normalizadas, sin tildes).
const SONG_CONFIRM_PHRASES = new Set([
  'esa es', 'es esa', 'esa misma', 'esta es', 'esta misma', 'esa es la cancion',
  'si es esa', 'esa si', 'de una', 'por supuesto', 'claro que si', 'me sirve',
  'si sirve', 'me gusta', 'descargala', 'bajala', 'mandala', 'enviala',
])

// Frases que piden cambiar de cancion en vez de descargar o cancelar.
const SONG_CHANGE_PHRASES = new Set([
  'cambiala', 'cambialo', 'cambia', 'cambiar', 'cambia la cancion', 'cambiar la cancion',
  'cambia esa', 'cambia por otra', 'cambiala por otra', 'cambialo por otro', 'corrige', 'corregir',
  'otra', 'otro', 'otras', 'otros', 'otra cancion', 'otro tema', 'mejor otra', 'mejor otro',
  'prueba otra', 'busca otra', 'pon otra', 'dame otra', 'mandame otra', 'pasame otra',
  'no es', 'no era', 'no es esa', 'no es este', 'esa no es', 'ese no es', 'no es la cancion',
  'no me gusta', 'no sirve', 'no me sirve', 'no es lo que buscaba',
])

const pending = new Map()
const songRequests = new Map()
const removals = new Map()

function normalizeWord(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,!¡?¿;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Quita menciones (@pixelbot, @573...) para reconocer un "sí" o un "no" limpios.
function plainReplyText(text) {
  return normalizeWord(String(text || '').replace(/@\S+/g, ' '))
}

function shortWords(text) {
  return plainReplyText(text).split(/\s+/).filter(Boolean)
}

// En .yt solo se actúa si el mensaje menciona al bot (@pixelbot), ya sea como
// mención real de WhatsApp o escrito en el texto. Así un "sí"/"ok" dichos en la
// charla no descargan audio por accidente.
function mentionsBot(sock, message, text) {
  const bots = botJids(sock)
  if (bots.length) {
    const mentioned = mentionedJids(message)
    if (mentioned.some((jid) => bots.some((bot) => sameJid(bot, jid)))) return true
  }

  const configured = config.ai?.triggerName
  const names = Array.isArray(configured) ? configured : [configured || 'pixelbot']
  const raw = String(text || '')
  return names
    .map((name) => String(name).replace(/^@/, '').trim())
    .filter(Boolean)
    .some((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(^|\\s)@${escaped}(?=$|[\\s.,!?;:])`, 'i').test(raw)
    })
}

// Saludos y preguntas con @pixelbot se dejan para la IA, no se toman como canción.
function looksLikeChat(text) {
  const raw = String(text || '').replace(/@\S+/g, ' ').trim()
  if (raw.includes('?')) return true
  const value = plainReplyText(text)
  if (/\bbienvenida\b|\bwelcome\b/.test(value)) return true
  return /^(hola|buenas|gracias|graciass|thanks|que tal|como estas|cual es|que es|quien es|por que|para que|sabes|puedes|dime|explica|ayuda|como se)\b/.test(
    value,
  )
}

function looksLikeConfirm(text) {
  const words = shortWords(text)
  return words.length > 0 && words.length <= 3 && words.some((word) => CONFIRM_WORDS.has(word))
}

function looksLikeCancel(text) {
  const words = shortWords(text)
  return words.length > 0 && words.length <= 3 && words.some((word) => CANCEL_WORDS.has(word))
}

// En .yt, con @pixelbot en el mensaje, se acepta cualquier gesto positivo: palabras, frases o emojis.
function looksLikeSongConfirm(text) {
  const words = shortWords(text)
  if (!words.length) return false
  if (SONG_CONFIRM_PHRASES.has(words.join(' '))) return true
  return words.length <= 3 && words.some((word) => CONFIRM_WORDS.has(word))
}

// "no es", "no era", etc. son peticiones de cambio, no cancelaciones.
function looksLikeSongCancel(text) {
  const words = shortWords(text)
  if (SONG_CHANGE_PHRASES.has(words.join(' '))) return false
  return looksLikeCancel(text)
}

const SONG_CHANGE_TOKENS = new Set([
  'cambiala', 'cambialo', 'cambia', 'cambiar', 'corrige', 'corregir',
  'otra', 'otro', 'otras', 'otros',
])

function mentionsSongChange(text) {
  return shortWords(text).some((word) => SONG_CHANGE_TOKENS.has(word))
}

function isSongChangeRequest(text) {
  const words = shortWords(text)
  return words.length > 0 && SONG_CHANGE_PHRASES.has(words.join(' '))
}

// Si mientras hay una cancion pendiente escriben otra cosa, se toma como correccion del .yt.
function correctionQuery(text) {
  let value = String(text || '').trim()
  if (!value || value.startsWith(config.prefix)) return ''

  value = value.replace(/@\S+/g, ' ').replace(/\s+/g, ' ').trim()
  // "sí, cambiala por X" y similares: se quita el positivo inicial antes del prefijo.
  value = value.replace(
    /^(sí|si|sii|siii|sisas|sisa|sip|sipa|ok|okis|okey|kay|claro|dale|bueno|listo|vale|aja|ajá|ague|yep|yeah|yes|perfecto|genial|👍|👌|✅)\s*[,:;-]\s*/i,
    '',
  )

  const withoutStarter = value.replace(
    /^(cambiala|cámbiala|cambialo|cámbialo|cambia la canción|cambia la|cambiar|cambia|corrige|corregir|otra canción|otro tema|otra|otro|mejor otra|mejor|buscar|busca|prueba|ponme|pon|pose|dame|mandame|manda|pasame|pasa|envíame|envia|bajame|descargala|descarga|no es esa|no era|no es|esa no es)\s*(?:por\s+|a\s+|al\s+)?[,:;-]?\s*/i,
    '',
  )
  if (withoutStarter !== value) {
    value = withoutStarter.replace(/^(a|al|por)\s+/i, '')
  }
  value = value.replace(/^no\s*[,]?\s+/i, '').trim()
  value = value.replace(/[.,!¡?¿;:]+$/g, '').trim()

  return value
}

function contentOf(message) {
  const content = normalizeMessageContent(message?.message) || message?.message
  if (!content || typeof content !== 'object') return null
  const type = getContentType(content)
  return type ? content[type] || null : null
}

// Responder citando un mensaje del bot (la tarjeta de la cancion) tambien cuenta
// como hablarle: la gente suele confirmar con "si" citando la tarjeta, sin @.
export function quotesBotMessage(sock, message, action) {
  const info = contentOf(message)?.contextInfo
  if (!info) return false

  const bots = botJids(sock)
  if (info.participant && bots.some((bot) => sameJid(bot, info.participant))) return true

  // Respaldo: id de la propia tarjeta pendiente o de algo que acabamos de enviar.
  if (action?.cardId && info.stanzaId === action.cardId) return true
  return Boolean(info.stanzaId) && isOwnSent({ key: { id: info.stanzaId } })
}

export function mentionedJids(message) {
  return contentOf(message)?.contextInfo?.mentionedJid || []
}

export function quotedParticipant(message) {
  return contentOf(message)?.contextInfo?.participant || ''
}

export function cleanTarget(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^@+/, '')
    .replace(/^(a|al|para)\s+/i, '')
    .replace(/\s+(del|de el)\s+grupo$/i, '')
    .trim()
}

function toJid(raw) {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (value.includes('@')) return value

  const digits = value.replace(/\D/g, '')
  return digits ? `${digits}@s.whatsapp.net` : ''
}

function normalizeName(text) {
  return normalizeWord(text).replace(/^@/, '').replace(/\s+/g, ' ')
}

export function findByText(metadata, raw) {
  const wanted = normalizeName(raw)
  if (!wanted) return []

  const digits = wanted.replace(/\D/g, '')
  const matches = []

  for (const participant of metadata?.participants || []) {
    const candidateJids = [participant.phoneNumber, participant.id, participant.lid]
      .filter(Boolean)
      .map((jid) => String(jid))

    if (digits.length >= 6 && candidateJids.some((jid) => jid.startsWith(digits))) {
      matches.push(participant)
      continue
    }

    const names = [participant.name, participant.notify, participant.verifiedName]
      .filter(Boolean)
      .map(normalizeName)

    if (names.some((name) => name === wanted || (wanted.length >= 3 && name.includes(wanted)))) {
      matches.push(participant)
    }
  }

  return matches
}

export function resolveTarget(sock, info, message, rawTarget) {
  const metadata = info.metadata
  if (!metadata?.participants) return { ok: false, error: 'No pude leer los miembros del grupo.' }

  const bots = botJids(sock)
  const isBot = (jid) => bots.some((bot) => sameJid(bot, jid))

  for (const jid of [...mentionedJids(message), quotedParticipant(message)].filter(Boolean)) {
    const participant = findParticipant(metadata, jid)
    if (participant && !isBot(participant.id)) return { ok: true, participant }
  }

  const cleaned = cleanTarget(rawTarget)
  if (!cleaned) {
    return { ok: false, error: 'No sé a quién sacar. Menciónalo con @ o responde a su mensaje.' }
  }

  const byJid = findParticipant(metadata, toJid(cleaned))
  if (byJid) return { ok: true, participant: byJid }

  const found = findByText(metadata, cleaned)
  const unique = []
  for (const participant of found) {
    if (!unique.some((item) => sameJid(item.id, participant.id))) unique.push(participant)
  }

  if (unique.length === 1) return { ok: true, participant: unique[0] }
  if (unique.length > 1) {
    const names = unique.slice(0, 5).map(participantName).join(', ')
    return {
      ok: false,
      error: `Hay varias personas que coinciden: ${names}. Menciónala con @ para no confundirme.`,
    }
  }

  return { ok: false, error: `No encontré a "${cleaned}" en el grupo.` }
}

function validateTarget(sock, info, participant) {
  const targetJid = participant?.id
  if (!targetJid) return 'No pude identificar a esa persona.'

  if (sameJid(targetJid, info.sender)) return 'No me pidas que te saque a ti mismo.'
  if (botJids(sock).some((bot) => sameJid(bot, targetJid))) return 'No puedo sacarme a mi mismo.'

  const owners = Array.isArray(config.owners) ? config.owners : []
  if (owners.some((owner) => sameJid(owner, targetJid))) return 'No puedo sacar al owner del bot.'

  if (participant.admin === 'superadmin' || sameJid(info.metadata?.owner, targetJid)) {
    return 'Esa persona es el creador del grupo; WhatsApp no me deja sacarla.'
  }

  if (participant.admin) {
    return `${participantName(participant)} es admin del grupo. Quitale el admin manualmente y luego la saco.`
  }

  return ''
}

function checkRate(jid) {
  const limit = Math.max(1, Number(config.moderation?.maxRemovalsPer10Min) || 3)
  const windowMs = 10 * 60 * 1000
  const now = Date.now()
  const recent = (removals.get(jid) || []).filter((time) => now - time < windowMs)

  removals.set(jid, recent)
  return recent.length >= limit ? limit : 0
}

function rememberRemoval(jid) {
  removals.set(jid, [...(removals.get(jid) || []), Date.now()])
}

function pendingKey(info) {
  return `${info.jid}:${info.sender}`
}

function pendingFor(info) {
  return pending.get(pendingKey(info))
}

// Cada búsqueda de canción recibe un número de generación. Una búsqueda nueva
// invalida la anterior de ese chat y usuario: si la vieja termina después, ya no
// puede publicar su tarjeta ni pisar la nueva.
export function beginSongRequest(info) {
  const key = pendingKey(info)
  const generation = (songRequests.get(key)?.generation || 0) + 1
  songRequests.set(key, { generation })

  if (pending.get(key)?.type === 'yt') pending.delete(key)
  return generation
}

export function isSongRequestCurrent(info, generation) {
  return songRequests.get(pendingKey(info))?.generation === generation
}

export function isSongRequestInFlight(info) {
  return songRequests.has(pendingKey(info))
}

export function finishSongRequest(info, generation) {
  const key = pendingKey(info)
  if (songRequests.get(key)?.generation === generation) songRequests.delete(key)
}

export function setPendingAction(info, action) {
  const fallbackTtl = Math.max(15000, Number(config.moderation?.confirmTtlMs) || 90000)
  // Algunas acciones (la tarjeta de .yt) duran mas que una expulsion normal.
  const ttl = Math.max(15000, Number(action.ttlMs) || fallbackTtl)
  const now = Date.now()
  const key = pendingKey(info)

  // Las acciones vencidas se limpian aqui tambien (las de .yt guardan el audio en memoria).
  for (const [pendingKeyValue, previous] of pending) {
    if (previous.expiresAt < now) pending.delete(pendingKeyValue)
  }

  // Una búsqueda vieja que termina tarde no puede revivir su tarjeta.
  if (action.generation != null) {
    const current = songRequests.get(key)
    if (!current || current.generation !== action.generation) return 0
  }

  pending.set(key, {
    ...action,
    type: action.type || 'kick',
    expiresAt: now + ttl,
  })
  return Math.round(ttl / 1000)
}

function setPending(info, participant, name) {
  return setPendingAction(info, { type: 'kick', participant, name })
}

function clearPending(info) {
  return pending.delete(pendingKey(info))
}

export function clearPendingAction(info) {
  return clearPending(info)
}

// Consume la acción pendiente de forma atómica: quien la recibe la borra antes
// de empezar a trabajar (descargar, expulsar...), así un segundo "sí" no la repite.
export function takePendingAction(info) {
  const key = pendingKey(info)
  const action = pending.get(key)
  if (!action) return null
  pending.delete(key)
  return action
}

async function removeParticipant(sock, jid, action, info, reply) {
  const target = action.participant
  const targetJid = target?.id

  if (!targetJid) {
    await reply(`Ya no encuentro a ${action.name} en el grupo.`)
    return
  }

  try {
    const results = await sock.groupParticipantsUpdate(jid, [targetJid], 'remove')
    invalidateGroup(jid)

    const status = String(results?.[0]?.status ?? '200')

    if (status === '200') {
      rememberRemoval(jid)
      console.log(`[MOD] ${info.sender} saco a ${action.name} de ${jid}`)
      await reply(`✅ ${action.name} ya no está en el grupo.`)
      return
    }

    if (status === '403') {
      await reply('WhatsApp no me dejó sacarlo. Revisa que yo siga siendo admin y que no sea admin del grupo.')
      return
    }

    if (status === '404' || status === '406') {
      await reply(`${action.name} ya no está en el grupo.`)
      return
    }

    await reply(`No pude sacar a ${action.name} (código ${status}).`)
  } catch (error) {
    invalidateGroup(jid)
    console.log(`[ERROR] No pude expulsar a ${action.name}: ${error.message}`)
    await reply(`No pude sacar a ${action.name}. Revisa que yo siga siendo admin del grupo.`)
  }
}

// Vuelve a validar permisos, bot admin y objetivo justo antes de expulsar.
async function executePendingKick(sock, message, action, reply) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  invalidateGroup(jid)
  const info = await memberInfo(sock, message)

  if (!info.isGroup) {
    await reply('Solo puedo sacar gente de un grupo.')
    return
  }

  if (!info.isAdmin || message?.key?.fromMe || botJids(sock).some((bot) => sameJid(bot, info.sender))) {
    await reply('Solo un admin del grupo puede expulsar gente.')
    return
  }

  const metadata = await groupMetadata(sock, jid)
  const target = findParticipant(metadata, action.participant?.id)

  if (!target) {
    await reply(`${action.name} ya no está en el grupo.`)
    return
  }

  const problem = validateTarget(sock, info, target)
  if (problem) {
    await reply(problem)
    return
  }

  if (!(await isBotAdmin(sock, jid))) {
    await reply('Necesito ser admin del grupo para sacar gente. Hazme admin y me lo pides de nuevo.')
    return
  }

  const limit = checkRate(jid)
  if (limit) {
    await reply(`Para no arriesgar la cuenta, el límite es ${limit} expulsiones cada 10 minutos. Intenta más tarde.`)
    return
  }

  await removeParticipant(sock, jid, { participant: target, name: action.name }, info, reply)
}

// Se llama antes que la IA: un "sí"/"no" limpio confirma o cancela sin gastar cupo de IA.
// En .yt además hace falta mencionar a @pixelbot o citar su tarjeta (ver abajo).
export async function handlePendingReply(sock, message, text) {
  const jid = message?.key?.remoteJid
  if (!jid || message?.key?.fromMe || isOwnSent(message)) return false
  // Un comando (p.ej. ".tts sí") no debe confirmar una accion pendiente.
  if (String(text || '').trim().startsWith(config.prefix)) return false

  const key = `${jid}:${senderJid(message)}`
  const requestInfo = { jid, sender: senderJid(message) }
  const action = pending.get(key)
  const rawText = String(text || '')
  const mentionOnly = rawText.trim().length > 0 && rawText.replace(/@\S+/g, ' ').trim().length === 0

  if (!action) {
    // Mientras la búsqueda de un cambio está en curso, un "@pixelbot" suelto es
    // parte de la misma petición: no debe despertar a la IA ni lanzar otra búsqueda.
    if (mentionOnly && mentionsBot(sock, message, text) && isSongRequestInFlight(requestInfo)) {
      return true
    }
    return false
  }

  if (action.expiresAt < Date.now()) {
    pending.delete(key)
    return false
  }

  const type = action.type || 'kick'

  // En .yt hace falta mencionar a @pixelbot o responder citando su mensaje (la
  // tarjeta de la cancion). Un "sí"/"ok"/"no" suelto en la charla (o una reacción
  // a la tarjeta sin mención) no debe descargar ni cancelar nada.
  if (type === 'yt' && !mentionsBot(sock, message, text) && !quotesBotMessage(sock, message, action)) {
    return false
  }

  // Un pedido de sticker no es una corrección de la canción pendiente: se descarta
  // la canción y el mensaje sigue su curso normal (.ss con el enlace o el video citado).
  if (type === 'yt' && hasStickerIntent(text)) {
    pending.delete(key)
    return false
  }

  // "@pixelbot" a secas también confirma (por mención real o texto escrito).

  // Un pedido explicito de cambio gana sobre un "sí" que viniera antes ("@pixelbot sí, cambiala por X").
  const changeRequested = type === 'yt' && mentionsSongChange(text)
  const confirm = changeRequested
    ? false
    : (type === 'yt' && mentionOnly) || (type === 'yt' ? looksLikeSongConfirm(text) : looksLikeConfirm(text))
  const cancel = changeRequested ? false : type === 'yt' ? looksLikeSongCancel(text) : looksLikeCancel(text)
  const reply = (replyText) => responder(sock, message, { text: replyText }, { command: type })

  // En .yt cualquier otro texto con @pixelbot es una correccion. "cambiala" solo pide otra cancion:
  // se mantiene la accion pendiente y se espera el nombre o el link.
  if (type === 'yt' && !confirm && !cancel) {
    if (looksLikeChat(text)) return false

    const query = correctionQuery(text)

    if (isSongChangeRequest(text) || (changeRequested && !query)) {
      await reply(
        '¿Cuál canción quieres? Escribe *@pixelbot <nombre o link>* (o *@pixelbot no* para cancelar).',
      )
      return true
    }

    if (!query) return false

    // Se marca la búsqueda como en curso antes del import: si llega un
    // "@pixelbot" suelto justo después, se consume sin lanzar otra búsqueda.
    const generation = beginSongRequest(requestInfo)
    try {
      const { invokeCommand } = await import('../utils/commands.js')
      await invokeCommand(sock, message, 'yt', query)
    } catch (error) {
      console.log(`[ERROR] No pude corregir la cancion: ${error.message}`)
      await reply('No pude buscar esa corrección. Intenta de nuevo con .yt <nombre>.')
    } finally {
      finishSongRequest(requestInfo, generation)
    }
    return true
  }

  if (!confirm && !cancel) return false

  // Se consume antes de cualquier await: la descarga (o la expulsión) ya no
  // puede repetirse por un segundo "sí" que llegue mientras trabaja.
  const consumed = takePendingAction(requestInfo)
  if (!consumed) return false

  if (cancel) {
    const cancelText =
      consumed.type === 'add'
        ? 'Listo, no agrego a nadie.'
        : consumed.type === 'promote'
          ? 'Listo, no doy admin.'
          : consumed.type === 'yt'
            ? 'Listo, no envío el audio.'
            : 'Listo, no saco a nadie.'
    await reply(cancelText)
    return true
  }

  if (consumed.type === 'yt') {
    const { executePendingYt } = await import('./yt.js')
    await executePendingYt(sock, message, consumed, reply)
    return true
  }

  if (consumed.type === 'add') {
    const { executePendingAdd } = await import('./add.js')
    await executePendingAdd(sock, message, consumed, reply)
    return true
  }

  if (consumed.type === 'promote') {
    const { executePendingPromote } = await import('./promote.js')
    await executePendingPromote(sock, message, consumed, reply)
    return true
  }

  await executePendingKick(sock, message, consumed, reply)
  return true
}

export default {
  name: 'kick',
  usage: '.kick @usuario',
  description:
    'Expulsa a un miembro del grupo (solo si quien lo pide es admin del grupo y el bot es admin). ' +
    'Si el usuario pide expulsar a alguien, llama esta herramienta con el nombre o numero en args, ' +
    'o con args vacio si lo menciono con @ o respondio a su mensaje. ' +
    'La herramienta pedira confirmacion: cuando el usuario responda que si, vuelve a llamarla con args "si".',

  async run(ctx) {
    if (!ctx.viaAI) {
      await ctx.reply('Eso se pide hablando: *@pixelbot expulsa a X*.')
      return
    }

    const info = await memberInfo(ctx.sock, ctx.message)

    if (!info.isGroup) {
      await ctx.reply('Solo puedo sacar gente de un grupo.')
      return
    }

    if (!info.isAdmin || ctx.message?.key?.fromMe || botJids(ctx.sock).some((bot) => sameJid(bot, info.sender))) {
      await ctx.reply('Solo un admin del grupo puede expulsar gente.')
      return
    }

    const action = pendingFor(info)
    if (action && action.expiresAt < Date.now()) clearPending(info)

    if (looksLikeCancel(ctx.argsText)) {
      const cancelled = clearPending(info)
      await ctx.reply(cancelled ? 'Listo, no saco a nadie.' : 'No había ninguna expulsión pendiente.')
      return
    }

    const confirming =
      looksLikeConfirm(ctx.argsText) || (pendingFor(info) && looksLikeConfirm(ctx.text))

    if (confirming) {
      const current = pendingFor(info)
      clearPending(info)

      if (!current) {
        await ctx.reply('No hay ninguna expulsión pendiente. Dime a quién quieres sacar.')
        return
      }

      await executePendingKick(ctx.sock, ctx.message, current, ctx.reply)
      return
    }

    if (checkRate(info.jid)) {
      const limit = Number(config.moderation?.maxRemovalsPer10Min) || 3
      await ctx.reply(
        `Para no arriesgar la cuenta, el límite es ${limit} expulsiones cada 10 minutos. Intenta más tarde.`,
      )
      return
    }

    if (!(await isBotAdmin(ctx.sock, info.jid))) {
      await ctx.reply('Necesito ser admin del grupo para sacar gente. Hazme admin y me lo pides de nuevo.')
      return
    }

    const resolved = resolveTarget(ctx.sock, info, ctx.message, ctx.argsText)
    if (!resolved.ok) {
      await ctx.reply(resolved.error)
      return
    }

    const problem = validateTarget(ctx.sock, info, resolved.participant)
    if (problem) {
      await ctx.reply(problem)
      return
    }

    const name = participantName(resolved.participant)
    const seconds = setPending(info, resolved.participant, name)

    await ctx.reply(
      `⚠️ Voy a sacar a *${name}* del grupo.\n` +
        `Confirma con *sí* (o *@pixelbot sí*) o cancela con *no*.\n` +
        `_(vence en ${seconds} segundos)_`,
    )
  },
}
