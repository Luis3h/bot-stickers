import config from '../config.js'
import { getDb } from './db.js'
import { sendTracked } from './outgoing.js'
import { botJids, groupMetadata, participantMention, sameJid } from './roles.js'

const DEFAULT_TEMPLATE = [
  '╭━━━━━━━━━━━━━━━━━━╮',
  '   ✨ 𝐁𝐈𝐄𝐍𝐕𝐄𝐍𝐈𝐃𝐎 ✨',
  '╰━━━━━━━━━━━━━━━━━━╯',
  '',
  '👋  Hola {nombre}',
  'Te damos la bienvenida a *{grupo}*',
  '',
  '📜  *𝐑𝐄𝐆𝐋𝐀𝐒 𝐃𝐄𝐋 𝐆𝐑𝐔𝐏𝐎*',
  '{reglas}',
  '',
  '━━━━━━━━━━━━━━━━━━',
  '👥  Miembros: *{miembros}*',
  '🎉  Pásala bien y haz que se sienta en casa',
].join('\n')

// WhatsApp no acepta captions de imagen muy largos.
const MAX_CAPTION_CHARS = 1000
const MAX_RULES_CHARS = 900

export function groupSettings(jid) {
  const row = getDb().prepare('SELECT data FROM group_settings WHERE jid = ?').get(String(jid || ''))
  if (!row) return {}
  try {
    const parsed = JSON.parse(row.data)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function groupRules(jid) {
  const rules = groupSettings(jid).rules
  if (typeof rules === 'string' && rules.trim()) return rules.trim()
  return String(config.welcome?.rules || '').trim()
}

export function setGroupRules(jid, text) {
  const rules = String(text || '').trim()

  if (!rules) return { ok: false, error: 'Las reglas no pueden estar vacias.' }
  if (rules.length > MAX_RULES_CHARS) {
    return { ok: false, error: `Las reglas no pueden pasar de ${MAX_RULES_CHARS} caracteres.` }
  }

  const data = {
    ...groupSettings(jid),
    rules,
    updatedAt: new Date().toISOString(),
  }
  getDb()
    .prepare(
      'INSERT OR REPLACE INTO group_settings (jid, data, updated_at) VALUES (?, ?, ?)',
    )
    .run(String(jid), JSON.stringify(data), data.updatedAt)

  return { ok: true, rules }
}

export function welcomeEnabled(jid) {
  const onlyGroupJid = String(config.onlyGroupJid || '').trim()
  if (onlyGroupJid && String(jid) !== onlyGroupJid) return false

  const value = groupSettings(jid).welcome
  if (typeof value === 'boolean') return value

  if (onlyGroupJid) return String(jid) === onlyGroupJid

  return Boolean(config.welcome?.enabled)
}

// Las reglas van dentro del marco de la bienvenida: se prefija cada linea para
// que .rules, .setrules y la bienvenida usen siempre el mismo texto.
function frameRules(rules) {
  const text = String(rules || '').trim() || '(sin reglas configuradas)'
  return text
    .split('\n')
    .map((line) => (line.trim() ? `│ ${line}` : '│'))
    .join('\n')
}

export function buildWelcomeText({ names, group, rules, members }) {
  const template = String(config.welcome?.text || DEFAULT_TEMPLATE)

  return template
    .replace(/\{nombre\}/g, names)
    .replace(/\{usuario\}/g, names)
    .replace(/\{menciones\}/g, names)
    .replace(/\{grupo\}/g, group)
    .replace(/\{reglas\}/g, frameRules(rules))
    .replace(/\{miembros\}/g, String(members))
}

async function groupPhoto(sock, jid) {
  try {
    const url = await sock.profilePictureUrl(jid, 'image', 5000)
    if (!url) return null

    // Sin timeout, una foto que no responde dejaba la bienvenida colgada.
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!response.ok) return null

    return Buffer.from(await response.arrayBuffer())
  } catch {
    return null
  }
}

function participantId(participant) {
  return participant?.id || participant?.phoneNumber || participant?.lid || ''
}

function participantJids(participant) {
  return [participant?.id, participant?.phoneNumber, participant?.lid, participant?.participant]
    .filter(Boolean)
    .map(String)
}

function participantMatches(left, right) {
  const leftJids = participantJids(left)
  const rightJids = participantJids(right)
  return leftJids.some((a) => rightJids.some((b) => sameJid(a, b)))
}

export async function sendWelcome(sock, groupJid, participants) {
  const metadata = await groupMetadata(sock, groupJid)
  const names = participants.map(participantMention).filter(Boolean).join(', ')
  const mentions = participants.map(participantId).filter(Boolean)

  const text = buildWelcomeText({
    names: names || 'amig@',
    group: metadata?.subject || 'el grupo',
    rules: groupRules(groupJid),
    members: metadata?.participants?.length || participants.length,
  })

  if (config.welcome?.image !== false && text.length <= MAX_CAPTION_CHARS) {
    const image = await groupPhoto(sock, groupJid)
    if (image) {
      await sendTracked(sock, groupJid, { image, caption: text, mentions })
      return
    }
  }

  await sendTracked(sock, groupJid, { text, mentions })
}

const WELCOME_DEDUPE_MS = 60 * 1000
const recentlyWelcomed = []

function pruneRecentlyWelcomed(now = Date.now()) {
  for (let i = recentlyWelcomed.length - 1; i >= 0; i--) {
    if (now - recentlyWelcomed[i].at > WELCOME_DEDUPE_MS) recentlyWelcomed.splice(i, 1)
  }
}

function wasRecentlyWelcomed(jid, participant) {
  pruneRecentlyWelcomed()
  return recentlyWelcomed.some((entry) => entry.jid === jid && participantMatches(entry.participant, participant))
}

function rememberWelcomed(jid, participant) {
  recentlyWelcomed.push({ jid, participant: { ...participant }, at: Date.now() })
}

function forgetWelcomed(jid, participant) {
  for (let i = recentlyWelcomed.length - 1; i >= 0; i--) {
    const entry = recentlyWelcomed[i]
    if (entry.jid === jid && participantMatches(entry.participant, participant)) recentlyWelcomed.splice(i, 1)
  }
}

export async function handleParticipantsUpdate(sock, update) {
  const jid = update?.id
  if (!jid || update.action !== 'add') return
  if (!welcomeEnabled(jid)) return

  const bots = botJids(sock)
  const incoming = (update.participants || [])
    .map((participant) => {
      const id = participantId(participant)
      return id ? { ...participant, id } : null
    })
    .filter(Boolean)
    .filter((participant) => !bots.some((bot) => participantJids(participant).some((id) => sameJid(bot, id))))

  const participants = []
  for (const participant of incoming) {
    if (wasRecentlyWelcomed(jid, participant)) continue
    if (participants.some((other) => participantMatches(other, participant))) continue
    participants.push(participant)
  }

  if (!participants.length) return

  for (const participant of participants) rememberWelcomed(jid, participant)

  console.log(`[GRUPO] ${participants.length} nuevo(s) en ${jid}; mando bienvenida.`)
  try {
    await sendWelcome(sock, jid, participants)
  } catch (error) {
    for (const participant of participants) forgetWelcomed(jid, participant)
    throw error
  }
}
