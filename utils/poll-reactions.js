import { createHash, randomBytes } from 'node:crypto'
import config from '../config.js'
import {
  aesEncryptGCM,
  decryptPollVote,
  generateMessageID,
  getKeyAuthor,
  hmacSign,
  jidNormalizedUser,
  proto,
} from '@whiskeysockets/baileys'
import { extractMessageSecret, getStoredMessage } from './message-store.js'
import {
  castVote,
  findPollByMessageId,
  getPoll,
  getPollSecret,
  matchPollOption,
  memberNickname,
  openPolls,
  REACTION_EMOJIS,
  reactionToOption,
  readableJid,
  recentPollForChat,
  removeVote,
} from './polls.js'

function optionIndex(text) {
  const value = String(text || '').trim()
  const emoji = reactionToOption(value)
  if (emoji >= 0) return emoji
  if (/^(?:[1-9]|10)$/.test(value)) return Number(value) - 1
  return -1
}

function hashHex(value) {
  if (typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase()
  // Los votos nativos ya traen el SHA-256 de la opción como bytes; no hay que
  // volver a hashearlos o nunca coincidirían con las opciones de la encuesta.
  if (value instanceof Uint8Array && value.length === 32) return Buffer.from(value).toString('hex')
  if (value?.type === 'Buffer' && Array.isArray(value.data) && value.data.length === 32) {
    return Buffer.from(value.data).toString('hex')
  }
  return createHash('sha256').update(value).digest('hex')
}

function normalizeJid(jid) {
  const value = String(jid || '').trim()
  if (!value) return ''
  try {
    return jidNormalizedUser(value)
  } catch {
    return ''
  }
}

function uniqueJids(values) {
  const result = []
  for (const value of values) {
    const jid = normalizeJid(value)
    if (jid && !result.includes(jid)) result.push(jid)
  }
  return result
}

// En chats con LID, el cliente que vota puede cifrar usando el LID o el número
// (PN) del creador y del votante. Se juntan ambas representaciones conocidas.
async function relatedJids(values, sock) {
  const base = uniqueJids(values)
  const mapping = sock?.signalRepository?.lidMapping
  if (!mapping) return base

  const extra = []
  for (const jid of base) {
    try {
      if (jid.endsWith('@lid') && typeof mapping.getPNForLID === 'function') {
        const pn = await mapping.getPNForLID(jid)
        if (pn) extra.push(pn)
      } else if (jid.endsWith('@s.whatsapp.net') && typeof mapping.getLIDForPN === 'function') {
        const lid = await mapping.getLIDForPN(jid)
        if (lid) extra.push(lid)
      }
    } catch {
    }
  }
  return uniqueJids([...base, ...extra])
}

async function voteJidCandidates(sock, creationKey, voteKey) {
  const me = normalizeJid(sock?.user?.id)
  const meLid = normalizeJid(sock?.user?.lid)
  const meFallback = me || meLid || 'me'
  const meLidFallback = meLid || me || 'me'

  const creator = await relatedJids(
    [
      creationKey?.fromMe ? me : '',
      creationKey?.fromMe ? meLid : '',
      creationKey?.participant,
      creationKey?.participantAlt,
      creationKey?.remoteJid,
      creationKey?.remoteJidAlt,
      getKeyAuthor(creationKey, meFallback),
      getKeyAuthor(creationKey, meLidFallback),
    ],
    sock,
  )

  const voter = await relatedJids(
    [
      voteKey?.participant,
      voteKey?.participantAlt,
      voteKey?.remoteJidAlt,
      voteKey?.remoteJid,
      voteKey?.fromMe ? me : '',
      voteKey?.fromMe ? meLid : '',
      getKeyAuthor(voteKey, meFallback),
      getKeyAuthor(voteKey, meLidFallback),
    ],
    sock,
  )

  return { creator, voter }
}

function voterNameFor(chat, jid, pushName = '', alternatives = []) {
  const visible = String(pushName || '').trim()
  if (visible) return visible
  const nickname = memberNickname(chat, jid, alternatives)
  if (nickname) return nickname
  return readableJid(jid)
}

// Identidades del propio bot (PN y LID, siempre sin :device).
function isBotVoter(sock, jids) {
  const own = [sock?.user?.id, sock?.user?.jid, sock?.user?.lid]
    .map(normalizeJid)
    .filter(Boolean)
  if (!own.length) return false
  const values = (Array.isArray(jids) ? jids : [jids]).map(normalizeJid).filter(Boolean)
  return values.some((jid) => own.includes(jid))
}

// En grupos LID conviene guardar el número (PN) si Baileys conoce el mapeo:
// así el mismo votante no aparece duplicado como LID y como PN.
async function canonicalVoterJid(sock, jid) {
  const normalized = normalizeJid(jid)
  if (!normalized || !normalized.endsWith('@lid')) return normalized
  try {
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(normalized)
    return normalizeJid(pn) || normalized
  } catch {
    return normalized
  }
}

// Los votos nativos llegan como hashes SHA-256 del nombre de cada opción.
function recordSelectedOptions(poll, voter, selectedOptions, voterName = '') {
  // WhatsApp manda selectedOptions vacío cuando el usuario desmarca su voto.
  if (Array.isArray(selectedOptions) && !selectedOptions.length) {
    try {
      removeVote(poll.id, voter)
    } catch (error) {
      console.log(`[WARN] No pude quitar el voto de la encuesta #${poll.id}: ${error.message}`)
    }
    return
  }

  const hashes = poll.options.map((option) => hashHex(option))
  for (const selected of selectedOptions || []) {
    const index = hashes.indexOf(hashHex(selected))
    if (index < 0) continue
    try {
      castVote(poll.id, voter, index, voterName)
    } catch (error) {
      console.log(`[WARN] No pude registrar el voto de la encuesta #${poll.id}: ${error.message}`)
    }
  }
}

// event: events['message_reaction'] de Baileys (array o una sola reacción).
export function handleReactionEvent(event) {
  const reactions = Array.isArray(event) ? event : [event]

  for (const reaction of reactions) {
    const key = reaction?.key || {}
    const messageId = key.id
    const text = reaction?.reaction?.text
    if (!messageId || !text) continue
    if (key.fromMe) continue // las reacciones que el bot puso al crear la encuesta

    const option = optionIndex(text)
    if (option < 0) continue

    let poll
    try {
      poll = findPollByMessageId(messageId)
    } catch (error) {
      console.log(`[WARN] No pude leer la encuesta de la reacción: ${error.message}`)
      continue
    }
    if (!poll || poll.closed || option >= (poll.options?.length || 0)) continue

    const voter = key.participant || key.remoteJid || 'unknown'
    try {
      castVote(poll.id, voter, option, voterNameFor(poll.chat, voter))
    } catch (error) {
      console.log(`[WARN] No pude registrar el voto: ${error.message}`)
    }
  }
}

// event: events['messages.update'] de Baileys, cuando ya trae pollUpdates descifrados.
export function handlePollUpdateEvent(updates) {
  const list = Array.isArray(updates) ? updates : [updates]

  for (const update of list) {
    const messageId = update?.key?.id
    const pollUpdates = update?.update?.pollUpdates
    if (!messageId || !Array.isArray(pollUpdates)) continue

    let poll
    try {
      poll = findPollByMessageId(messageId)
    } catch (error) {
      console.log(`[WARN] No pude leer la encuesta del voto: ${error.message}`)
      continue
    }
    if (!poll || poll.closed) continue

    for (const item of pollUpdates) {
      const voterKey = item?.pollUpdateMessageKey
      const voter = getKeyAuthor(voterKey) || 'unknown'
      const name = voterKey?.fromMe ? 'PixelBot' : voterNameFor(poll.chat, voter)
      recordSelectedOptions(poll, voter, item?.vote?.selectedOptions, name)
    }
  }
}

// Los votos nativos llegan como mensajes pollUpdateMessage cifrados. Se
// descifran con el messageSecret que guardamos al crear la encuesta.
// Devuelve true si el mensaje era un voto (aunque no se haya podido leer).
export async function handlePollUpdateMessage(sock, message) {
  const content = message?.message?.pollUpdateMessage
  if (!content) return false

  const creationKey = content.pollCreationMessageKey
  const messageId = creationKey?.id
  if (!messageId) return true

  try {
    const poll = findPollByMessageId(messageId)
    if (!poll || poll.closed) return true

    // Primero el secreto del mensaje original guardado por getMessage; si el
    // store ya se vació, el que persistimos en SQLite al enviar la encuesta.
    const stored = getStoredMessage(messageId)
    const secret = extractMessageSecret(stored?.message) || getPollSecret(messageId)
    if (!secret) return true

    const { creator, voter } = await voteJidCandidates(sock, creationKey, message.key)

    let vote = null
    let matchedVoter = ''
    let lastError = null
    for (const pollCreatorJid of creator) {
      for (const voterJid of voter) {
        try {
          vote = decryptPollVote(content.vote, {
            pollEncKey: secret,
            pollCreatorJid,
            pollMsgId: messageId,
            voterJid,
          })
          matchedVoter = voterJid
          lastError = null
          break
        } catch (error) {
          lastError = error
        }
      }
      if (vote) break
    }

    if (!vote) throw lastError || new Error('No hay JID candidatos para descifrar el voto.')

    const voterId = (await canonicalVoterJid(sock, matchedVoter)) || matchedVoter || 'unknown'
    // El nombre se busca con todas las identidades conocidas del votante: el
    // voto puede llegar como @lid aunque member_stats lo tenga como PN (o al revés).
    const voterJids = [...new Set([matchedVoter, ...voter, voterId].filter(Boolean))]
    const name = isBotVoter(sock, voterJids)
      ? 'PixelBot'
      : voterNameFor(poll.chat, voterId, message.pushName, voterJids)
    recordSelectedOptions(poll, voterId, vote?.selectedOptions, name)
  } catch (error) {
    console.log(`[WARN] No pude descifrar un voto de encuesta: ${error.message}`)
  }

  return true
}

// JID con el que el resto de clientes ve al bot en este chat. En grupos LID
// manda el LID; en chats PN, el número. Ambos se usan para cifrar el voto.
export async function resolveBotVoteJids(sock, chat) {
  let pn = normalizeJid(sock?.user?.id)
  let lid = normalizeJid(sock?.user?.lid)
  const mapping = sock?.signalRepository?.lidMapping

  if (!lid && pn && typeof mapping?.getLIDForPN === 'function') {
    try {
      lid = normalizeJid(await mapping.getLIDForPN(pn))
    } catch {
    }
  }
  if (!pn && lid && typeof mapping?.getPNForLID === 'function') {
    try {
      pn = normalizeJid(await mapping.getPNForLID(lid))
    } catch {
    }
  }

  let preferLid = false
  const target = String(chat || '')
  if (target.endsWith('@lid')) {
    preferLid = true
  } else if (target.endsWith('@g.us')) {
    let mode = ''
    try {
      mode = (await sock?.groupMetadata?.(target))?.addressingMode || ''
    } catch {
    }
    preferLid = mode ? mode === 'lid' : Boolean(lid)
  }

  // El creador y el votante NO siempre comparten identidad: en grupos LID,
  // WhatsApp cifra el voto con el creador como LID y el votante como PN
  // (Baileys lo descifra igual en su manejo de pollUpdateMessage). Antes solo
  // se probaban pares creator === voter, por eso el voto podía no entregarse.
  const creatorOrder = preferLid ? [lid, pn] : [pn, lid]
  const voterOrder = [pn, lid]
  const candidates = []
  for (const creator of creatorOrder) {
    for (const voter of voterOrder) {
      if (!creator || !voter) continue
      if (candidates.some((item) => item.creator === creator && item.voter === voter)) continue
      candidates.push({ creator, voter })
    }
  }

  return { creator: candidates[0]?.creator || '', voter: candidates[0]?.voter || '', pn, lid, candidates }
}

// Construye el pollUpdateMessage cifrado con el mismo esquema que descifra
// Baileys (decryptPollVote): HMAC-SHA256 + AES-256-GCM.
export function buildPollVoteMessage({ poll, optionIndex, secret, creatorJid, voterJid, creationKey }) {
  const index = Number(optionIndex)
  if (!poll || !Number.isInteger(index) || index < 0 || index >= (poll.options?.length || 0)) {
    throw new Error('Opción inválida.')
  }
  if (!poll.messageId) throw new Error('La encuesta no tiene un mensaje de WhatsApp asociado.')
  if (!secret) throw new Error('Falta el messageSecret de la encuesta.')
  if (!creatorJid || !voterJid) throw new Error('Faltan los JID para cifrar el voto.')

  const selected = createHash('sha256').update(String(poll.options[index])).digest()
  const plaintext = proto.Message.PollVoteMessage.encode(
    proto.Message.PollVoteMessage.create({ selectedOptions: [selected] }),
  ).finish()

  const sign = Buffer.concat([
    Buffer.from(poll.messageId),
    Buffer.from(creatorJid),
    Buffer.from(voterJid),
    Buffer.from('Poll Vote'),
    Buffer.from([1]),
  ])
  const key0 = hmacSign(secret, new Uint8Array(32), 'sha256')
  const decKey = hmacSign(sign, key0, 'sha256')
  const iv = randomBytes(12)
  const aad = Buffer.from(`${poll.messageId}\u0000${voterJid}`)
  const encPayload = aesEncryptGCM(plaintext, decKey, iv, aad)

  // La key debe ser idéntica a la del mensaje original de la encuesta. En
  // grupos, los mensajes fromMe van sin participant: agregarlo hace que
  // WhatsApp no reconozca el voto y lo descarte.
  const original = creationKey || {}
  const pollCreationMessageKey = {
    remoteJid: original.remoteJid || poll.chat,
    fromMe: true,
    id: original.id || poll.messageId,
  }
  if (original.participant) pollCreationMessageKey.participant = original.participant

  return {
    pollCreationMessageKey,
    vote: { encPayload, encIv: iv },
    senderTimestampMs: Date.now(),
  }
}

export async function sendBotPollVote(sock, poll, optionIndex) {
  if (!sock) throw new Error('Socket no disponible.')
  if (!poll) throw new Error('No encontré la encuesta.')
  if (poll.closed) throw new Error('La encuesta ya está cerrada.')
  if (poll.closesAt <= Date.now()) throw new Error('La encuesta ya venció.')

  const index = Number(optionIndex)
  if (!Number.isInteger(index) || index < 0 || index >= (poll.options?.length || 0)) {
    throw new Error('Opción inválida.')
  }
  if (typeof sock.relayMessage !== 'function') throw new Error('El socket no puede enviar el voto.')

  const stored = getStoredMessage(poll.messageId)
  const secret = extractMessageSecret(stored?.message) || getPollSecret(poll.messageId)
  if (!secret) throw new Error('No tengo el messageSecret de esta encuesta.')

  const { creator, voter, candidates } = await resolveBotVoteJids(sock, poll.chat)
  if (!creator || !voter || !candidates?.length) throw new Error('No pude resolver el JID del bot.')

  let sent = null
  let lastError = null
  for (const pair of candidates) {
    const pollUpdateMessage = buildPollVoteMessage({
      poll,
      optionIndex: index,
      secret,
      creatorJid: pair.creator,
      voterJid: pair.voter,
      creationKey: stored?.key,
    })
    const messageId =
      typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : generateMessageID()

    try {
      await sock.relayMessage(poll.chat, { pollUpdateMessage }, {
        messageId,
        // Sin este nodo WhatsApp confirma el envío pero no entrega el voto.
        additionalNodes: [{ tag: 'meta', attrs: { polltype: 'vote', content_type: 'add_on' } }],
      })
      sent = { messageId, voter: pair.voter }
      break
    } catch (error) {
      lastError = error
    }
  }

  if (!sent) throw lastError || new Error('No pude enviar el voto de la encuesta.')

  try {
    castVote(poll.id, sent.voter, index, 'PixelBot')
  } catch (error) {
    console.log(`[WARN] El voto salió, pero no pude registrarlo en el panel: ${error.message}`)
  }

  return {
    ok: true,
    pollId: poll.id,
    messageId: sent.messageId,
    voter: sent.voter,
    optionIndex: index,
    option: poll.options[index],
  }
}

// Reacciona al mensaje de la encuesta con el emoji numerico de la opcion.
// Es la constancia visual cuando WhatsApp descarta el voto nativo fromMe.
export async function reactToPoll(sock, poll, optionIndex) {
  const index = Number(optionIndex)
  const emoji = REACTION_EMOJIS[index]
  if (!poll?.messageId) throw new Error('La encuesta no tiene un mensaje de WhatsApp asociado.')
  if (!emoji) throw new Error('No hay emoji numerico para esa opcion.')

  const stored = getStoredMessage(poll.messageId)
  const key = stored?.key || { remoteJid: poll.chat, fromMe: true, id: poll.messageId }
  await sock.sendMessage(poll.chat, { react: { text: emoji, key } })
  return { ok: true, emoji }
}

// Voto del bot en la encuesta reciente del chat (o en la indicada por id o por
// el mensaje citado). Devuelve la opcion elegida para que la IA confirme.
export async function voteInRecentPoll(sock, { chat, option, pollId, messageId } = {}) {
  if (config.polls?.enabled === false) return { ok: false, error: 'Las encuestas están desactivadas en este bot.' }
  if (!sock) return { ok: false, error: 'Socket no disponible.' }

  const target = String(chat || '').trim()
  let poll = null
  if (messageId) {
    poll = findPollByMessageId(messageId)
    // Es una encuesta citada que el bot no creo (o no tiene registrada): no se
    // cae a la mas reciente, porque votaria en la encuesta equivocada.
    if (!poll || poll.chat !== target) {
      return { ok: false, error: 'No tengo registrada esa encuesta; solo puedo votar en encuestas creadas por el bot.' }
    }
  }
  if (!poll) poll = recentPollForChat(target, { pollId })

  if (!poll) {
    return {
      ok: false,
      error:
        pollId !== undefined && pollId !== null && pollId !== ''
          ? 'No encontre esa encuesta abierta en este chat.'
          : 'No hay encuestas abiertas en este chat.',
    }
  }

  const match = matchPollOption(poll, option)
  if (!match.ok) return { ok: false, error: match.error, pollId: poll.id }

  let native = null
  let nativeError = null
  try {
    native = await sendBotPollVote(sock, poll, match.index)
  } catch (error) {
    nativeError = error
  }

  // La reaccion se intenta siempre: si el voto nativo se descarta en silencio,
  // al menos queda la constancia 1️⃣/2️⃣... visible en el chat.
  let reaction = null
  let reactionError = null
  try {
    reaction = await reactToPoll(sock, poll, match.index)
  } catch (error) {
    reactionError = error
    console.log(`[WARN] No pude reaccionar a la encuesta #${poll.id}: ${error.message}`)
  }

  if (!native && !reaction) {
    return {
      ok: false,
      pollId: poll.id,
      error: nativeError?.message || reactionError?.message || 'No pude votar ni reaccionar a la encuesta.',
    }
  }

  return {
    ok: true,
    pollId: poll.id,
    question: poll.question,
    option: poll.options[match.index],
    optionIndex: match.index,
    native: Boolean(native),
    reaction: Boolean(reaction),
    emoji: reaction?.emoji || '',
    warning: nativeError?.message || '',
  }
}

// Voto enviado por el bot. WhatsApp Multi-Device descarta los votos fromMe de
// dispositivos vinculados, por eso el panel ya no ofrece esta acción.
export async function voteAsBot(sock, { pollId, optionIndex, chatId } = {}) {
  if (!sock) return { ok: false, status: 503, error: 'Socket no disponible.' }

  let poll = null
  if (pollId !== undefined && pollId !== null && pollId !== '') poll = getPoll(pollId)
  if (!poll && chatId) {
    const target = String(chatId).trim()
    poll = openPolls().find((item) => item.chat === target) || null
  }
  if (!poll) return { ok: false, status: 404, error: 'No encontré la encuesta.' }

  try {
    return await sendBotPollVote(sock, poll, optionIndex)
  } catch (error) {
    return { ok: false, status: 400, error: error.message, pollId: poll.id }
  }
}
