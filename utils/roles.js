import { jidNormalizedUser } from '@whiskeysockets/baileys'
import config from '../config.js'

const CACHE_TTL = 30 * 1000
const cache = new Map()

function normalizeJid(jid) {
  const value = String(jid || '').trim()
  if (!value) return ''

  try {
    return jidNormalizedUser(value)
  } catch {
    return value
  }
}

// Compara dos JIDs. WhatsApp puede usar numeros de telefono (@s.whatsapp.net)
// o identidades LID (@lid) para la misma persona, pero nunca mezcla ambos.
export function sameJid(a, b) {
  const left = normalizeJid(a)
  const right = normalizeJid(b)
  if (!left || !right) return false
  if (left === right) return true

  const [leftUser, leftServer] = left.split('@')
  const [rightUser, rightServer] = right.split('@')
  if (leftServer !== rightServer) return false
  if (leftServer !== 's.whatsapp.net' && leftServer !== 'lid') return false

  return leftUser.split(':')[0] === rightUser.split(':')[0]
}

export function isGroupJid(jid) {
  return String(jid || '').endsWith('@g.us')
}

export function senderJid(message) {
  const key = message?.key || {}
  return normalizeJid(key.participant || key.participantAlt || key.remoteJid || '')
}

export function botJids(sock) {
  const user = sock?.user || {}
  return [user.id, user.jid, user.lid, user.deviceJid]
    .filter(Boolean)
    .map(normalizeJid)
    .filter(Boolean)
}

function ownerJids() {
  return (Array.isArray(config.owners) ? config.owners : [])
    .map(normalizeJid)
    .filter(Boolean)
}

// El creador se configura en config.ai.creatorJids (CREATOR_JIDS en .env). Ni owners ni admins cuentan.
export function creatorJids() {
  return (Array.isArray(config.ai?.creatorJids) ? config.ai.creatorJids : [])
    .map(normalizeJid)
    .filter(Boolean)
}

export function isCreatorJid(jid) {
  const value = normalizeJid(jid)
  if (!value) return false
  return creatorJids().some((creator) => sameJid(creator, value))
}

// El dueno es quien escribe desde su propia cuenta (fromMe) o un JID de config.owners.
export function isOwner(message) {
  if (message?.key?.fromMe) return true

  const sender = senderJid(message)
  if (!sender) return false

  return ownerJids().some((owner) => sameJid(owner, sender))
}

// Identidades que trae un mensaje para el remitente (teléfono, LID y alternativas).
export function senderJids(message) {
  const key = message?.key || {}
  return [key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt]
    .map(normalizeJid)
    .filter(Boolean)
}

export async function groupMetadata(sock, jid, { fresh = false } = {}) {
  if (!isGroupJid(jid)) return null

  const cached = cache.get(jid)
  if (!fresh && cached && Date.now() - cached.at < CACHE_TTL) return cached.metadata

  try {
    const metadata = await sock.groupMetadata(jid)
    cache.set(jid, { at: Date.now(), metadata })
    return metadata
  } catch (error) {
    console.log(`[WARN] No pude leer el grupo ${jid}: ${error.message}`)
    return cached?.metadata || null
  }
}

export function invalidateGroup(jid) {
  cache.delete(jid)
}

function participantJids(participant) {
  return [participant?.id, participant?.lid, participant?.phoneNumber]
    .map(normalizeJid)
    .filter(Boolean)
}

export function findParticipant(metadata, jid) {
  if (!metadata?.participants || !jid) return null

  return (
    metadata.participants.find((participant) =>
      participantJids(participant).some((candidate) => sameJid(candidate, jid)),
    ) || null
  )
}

export function isParticipantAdmin(participant) {
  return participant?.admin === 'admin' || participant?.admin === 'superadmin'
}

export function participantName(participant) {
  const fallback = String(participant?.phoneNumber || participant?.id || '').split('@')[0]
  return participant?.name || participant?.notify || participant?.verifiedName || fallback
}

export function participantMention(participant) {
  const jid = participant?.id || participant?.phoneNumber || participant?.lid || ''
  const user = String(jid).split('@')[0].split(':')[0]
  return user ? `@${user}` : ''
}

export function botParticipant(sock, metadata) {
  if (!metadata?.participants) return null

  const ids = botJids(sock)
  if (!ids.length) return null

  return (
    metadata.participants.find((participant) =>
      participantJids(participant).some((candidate) => ids.some((id) => sameJid(candidate, id))),
    ) || null
  )
}

export async function isBotAdmin(sock, jid) {
  const metadata = await groupMetadata(sock, jid)
  return isParticipantAdmin(botParticipant(sock, metadata))
}

export async function memberInfo(sock, message) {
  const jid = message?.key?.remoteJid || ''
  const sender = senderJid(message)
  const metadata = isGroupJid(jid) ? await groupMetadata(sock, jid) : null
  const participant = findParticipant(metadata, sender)

  return {
    jid,
    sender,
    metadata,
    participant,
    isGroup: isGroupJid(jid),
    isOwner: isOwner(message),
    isAdmin: isParticipantAdmin(participant),
    isSuperAdmin: participant?.admin === 'superadmin',
  }
}

// true solo si escribe el creador: la cuenta vinculada (fromMe) o un JID de
// config.ai.creatorJids, incluidas sus identidades LID/teléfono dentro del grupo.
// Ser admin del grupo NO alcanza.
export async function isCreatorMessage(sock, message) {
  if (message?.key?.fromMe) return true
  if (senderJids(message).some(isCreatorJid)) return true

  const chat = message?.key?.remoteJid || ''
  if (!isGroupJid(chat)) return false

  const metadata = await groupMetadata(sock, chat)
  if (!metadata) return false

  const sender = senderJid(message)
  const participant = findParticipant(metadata, sender)
  if (!participant) return false

  return participantJids(participant).some(isCreatorJid)
}

export async function logBotAdminStatus(sock) {
  const jid = String(config.onlyGroupJid || '').trim()
  if (!jid || !isGroupJid(jid)) return

  const metadata = await groupMetadata(sock, jid, { fresh: true })
  if (!metadata) return

  if (isParticipantAdmin(botParticipant(sock, metadata))) {
    console.log(`[OK] Soy admin de "${metadata.subject}" (puedo expulsar gente).`)
  } else {
    console.log(`[!] No soy admin de "${metadata.subject}": hazme admin para poder moderar.`)
  }
}
