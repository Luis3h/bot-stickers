import { jidNormalizedUser } from '@whiskeysockets/baileys'
import config from '../config.js'
import { isOwnSent } from './outgoing.js'

function normalizeJid(jid) {
  if (!jid) return ''

  const value = String(jid).trim()
  if (!value) return ''

  const withServer = value.includes('@') ? value : `${value.replace(/\D/g, '')}@s.whatsapp.net`

  try {
    return jidNormalizedUser(withServer)
  } catch {
    return withServer
  }
}

function senderCandidates(message) {
  const key = message?.key || {}
  return [key.participantAlt, key.participant, key.remoteJidAlt, key.remoteJid].filter(Boolean)
}

export function canRespond(message) {
  const jid = message?.key?.remoteJid
  if (!jid) return false
  if (jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
    return false
  }
  if (isOwnSent(message)) return false

  const onlyGroupJid = typeof config.onlyGroupJid === 'string' ? config.onlyGroupJid.trim() : ''
  if (onlyGroupJid) return jid === onlyGroupJid

  if (config.respondTo === 'all') return true

  if (config.respondTo === 'list') {
    if (message.key.fromMe) return true

    const allowed = new Set((config.allowedJids || []).map(normalizeJid).filter(Boolean))
    return senderCandidates(message).some((jid) => allowed.has(normalizeJid(jid)))
  }

  return Boolean(message.key.fromMe)
}
