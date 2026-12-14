import { kvGet, kvSet } from './db.js'
import { getMentionedJids } from './media.js'
import { senderJid } from './roles.js'
import { sendTracked } from './outgoing.js'

const KEY = 'afk_state_v1'

function load() {
  const data = kvGet(KEY, {})
  return data && typeof data === 'object' ? data : {}
}

function save(data) {
  kvSet(KEY, data)
}

function normJid(value) {
  return String(value || '').split('@')[0].split(':')[0].trim()
}

function chatKey(chatJid) {
  return String(chatJid || '').trim() || 'global'
}

export function setAfk(chatJid, userJid, { name = '', reason = '' } = {}) {
  const data = load()
  const chat = chatKey(chatJid)
  const user = normJid(userJid)
  if (!user) return null
  data[chat] = data[chat] && typeof data[chat] === 'object' ? data[chat] : {}
  const entry = {
    jid: String(userJid || ''),
    name: String(name || '').trim() || 'Alguien',
    reason: String(reason || '').trim() || 'AFK',
    since: Date.now(),
  }
  data[chat][user] = entry
  save(data)
  return entry
}

export function clearAfk(chatJid, userJid) {
  const data = load()
  const chat = chatKey(chatJid)
  const user = normJid(userJid)
  const entry = data?.[chat]?.[user] || null
  if (entry) {
    delete data[chat][user]
    if (Object.keys(data[chat]).length === 0) delete data[chat]
    save(data)
  }
  return entry
}

export function getAfk(chatJid, userJid) {
  const data = load()
  const chat = chatKey(chatJid)
  const user = normJid(userJid)
  return data?.[chat]?.[user] || null
}

export function getAfkEntries(chatJid, jids = []) {
  const data = load()
  const chat = chatKey(chatJid)
  const map = data?.[chat] && typeof data[chat] === 'object' ? data[chat] : {}
  const out = []
  const seen = new Set()
  for (const jid of jids) {
    const user = normJid(jid)
    if (!user || seen.has(user)) continue
    seen.add(user)
    const entry = map[user]
    if (entry) out.push(entry)
  }
  return out
}

export function formatSince(ms) {
  const total = Math.max(0, Math.floor((Date.now() - Number(ms || Date.now())) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m} min`
  return `${Math.max(1, total)}s`
}

function senderName(message) {
  const push = String(message?.pushName || '').trim()
  if (push) return push
  const jid = senderJid(message)
  return String(jid || '').split('@')[0].split(':')[0] || 'Alguien'
}

export async function handleAfk(sock, message, text) {
  const jid = message?.key?.remoteJid
  if (!jid) return { cleared: false, notified: false }

  const sender = senderJid(message)
  if (!sender) return { cleared: false, notified: false }

  // Si el usuario AFK vuelve a hablar (y no es solo poner .afk), lo quitamos.
  const isAfkCommand = /^\s*[./!]afk\b/i.test(String(text || ''))
  const prev = getAfk(jid, sender)
  let cleared = false
  if (prev && !isAfkCommand) {
    clearAfk(jid, sender)
    cleared = true
    await sendTracked(
      sock,
      jid,
      { text: `Bienvenido de vuelta, ${prev.name}. Ya no estás AFK (duraste ${formatSince(prev.since)}).` },
      { quoted: message },
    ).catch(() => {})
  }

  const mentioned = getMentionedJids(message.message)
  const ctx =
    message?.message?.extendedTextMessage?.contextInfo ||
    message?.message?.imageMessage?.contextInfo ||
    message?.message?.videoMessage?.contextInfo ||
    message?.message?.stickerMessage?.contextInfo ||
    message?.message?.documentMessage?.contextInfo ||
    null
  if (ctx?.participant) mentioned.push(ctx.participant)

  const afks = getAfkEntries(jid, mentioned)
  const senderNorm = normJid(sender)
  const notify = afks.filter((entry) => normJid(entry.jid) !== senderNorm)
  if (!notify.length) return { cleared, notified: false }

  const lines = notify.map((entry) => `• ${entry.name} está AFK: ${entry.reason} (${formatSince(entry.since)})`)
  await sendTracked(sock, jid, { text: lines.join('\n') }, { quoted: message }).catch(() => {})
  return { cleared, notified: true }
}

export function setAfkForMessage(message, reason) {
  const chat = message?.key?.remoteJid
  const sender = senderJid(message)
  return setAfk(chat, sender, { name: senderName(message), reason })
}
