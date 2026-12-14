import config from '../config.js'
import { getDb } from './db.js'

export const REACTION_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟']

// WhatsApp acepta entre 2 y 12 opciones en una encuesta nativa.
export const MAX_POLL_OPTIONS = 12

export function maxPollOptions() {
  const configured = Number(config.polls?.maxOptions)
  const limit = Number.isFinite(configured) ? configured : MAX_POLL_OPTIONS
  return Math.min(MAX_POLL_OPTIONS, Math.max(2, limit))
}

// Convierte la reaccion de WhatsApp en el indice (base 0) de la opcion.
export function reactionToOption(emoji) {
  const value = String(emoji || '').trim()
  const index = REACTION_EMOJIS.indexOf(value)
  if (index >= 0) return index

  // Algunos clientes quitan el selector de variación; compara tambien sin el.
  const normalized = value.replace(/\uFE0F/g, '')
  return REACTION_EMOJIS.findIndex((item) => item.replace(/\uFE0F/g, '') === normalized)
}

function mapPoll(row) {
  if (!row) return null
  let options = []
  try {
    const parsed = JSON.parse(row.options)
    if (Array.isArray(parsed)) options = parsed.filter((item) => typeof item === 'string')
  } catch {
    options = []
  }

  return {
    id: Number(row.id),
    chat: row.chat,
    creator: row.creator,
    question: row.question,
    options,
    messageId: row.message_id || null,
    closesAt: Number(row.closes_at),
    closed: Number(row.closed),
    createdAt: row.created_at,
  }
}

export function createPoll({ chat, creator, question, options, messageId = null, closesAt } = {}) {
  const db = getDb()
  const targetChat = String(chat || '').trim()
  const title = String(question || '').trim()
  const list = Array.isArray(options) ? options.map((item) => String(item || '').trim()).filter(Boolean) : []

  if (!targetChat) return { ok: false, error: 'No hay un chat valido.' }
  if (!title) return { ok: false, error: 'Falta la pregunta de la encuesta.' }

  const max = maxPollOptions()
  if (list.length < 2) return { ok: false, error: 'La encuesta necesita al menos 2 opciones.' }
  if (list.length > max) return { ok: false, error: `Maximo ${max} opciones por encuesta.` }

  const seen = new Set()
  const unique = []
  for (const option of list) {
    const key = option.toLocaleLowerCase('es')
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(option)
  }
  if (unique.length < 2) return { ok: false, error: 'Las opciones deben ser distintas.' }

  const closes = Number(closesAt)
  const when = Number.isFinite(closes) && closes > Date.now() ? Math.floor(closes) : Date.now()

  const info = db
    .prepare(
      'INSERT INTO polls (chat, creator, question, options, message_id, closes_at, closed, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    )
    .run(
      targetChat,
      String(creator || ''),
      title,
      JSON.stringify(unique),
      messageId ? String(messageId) : null,
      when,
      new Date().toISOString(),
    )

  return { ok: true, id: Number(info.lastInsertRowid), closesAt: when }
}

export function setPollMessageId(id, messageId) {
  if (!messageId) return { ok: false, changes: 0 }
  const info = getDb()
    .prepare('UPDATE polls SET message_id = ? WHERE id = ?')
    .run(String(messageId), Number(id))
  return { ok: info.changes > 0, changes: info.changes }
}

// La clave con la que WhatsApp cifra los votos de una encuesta nativa. Se guarda
// en kv (no en la tabla polls) para poder descifrar los votos que lleguen después.
export function setPollSecret(messageId, secret) {
  if (!messageId || !secret) return { ok: false }
  const value = Buffer.from(secret).toString('base64')
  getDb()
    .prepare(
      'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .run(`poll_secret:${messageId}`, value)
  return { ok: true }
}

export function getPollSecret(messageId) {
  if (!messageId) return null
  const row = getDb().prepare('SELECT value FROM kv WHERE key = ?').get(`poll_secret:${messageId}`)
  if (!row?.value) return null
  return Buffer.from(String(row.value), 'base64')
}

export function getPoll(id) {
  const numeric = Number(id)
  if (!Number.isInteger(numeric) || numeric <= 0) return null
  return mapPoll(getDb().prepare('SELECT * FROM polls WHERE id = ?').get(numeric))
}

export function openPolls() {
  return getDb()
    .prepare('SELECT * FROM polls WHERE closed = 0 ORDER BY id DESC LIMIT 200')
    .all()
    .map(mapPoll)
}

export function findPollByMessageId(messageId) {
  if (!messageId) return null
  return mapPoll(
    getDb()
      .prepare('SELECT * FROM polls WHERE message_id = ? ORDER BY id DESC LIMIT 1')
      .get(String(messageId)),
  )
}

// Encuesta abierta mas reciente del chat (o una concreta por id). Ignora las
// vencidas aunque el tick todavia no las haya marcado como cerradas.
export function recentPollForChat(chat, { pollId, now = Date.now() } = {}) {
  const target = String(chat || '').trim()
  if (!target) return null

  if (pollId !== undefined && pollId !== null && pollId !== '') {
    const poll = getPoll(pollId)
    if (!poll || poll.chat !== target) return null
    return !poll.closed && poll.closesAt > now ? poll : null
  }

  return (
    openPolls().find(
      (poll) => poll.chat === target && !poll.closed && poll.closesAt > now,
    ) || null
  )
}

function normalizeOptionText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function optionListText(options) {
  return options.map((option, index) => `${index + 1}. ${option}`).join(' | ')
}

// Acepta la opcion por texto (sin importar tildes/mayusculas), por numero
// (1-based), por la reaccion 1️⃣... o por una coincidencia parcial inequivoca.
export function matchPollOption(poll, input) {
  const options = Array.isArray(poll?.options) ? poll.options : []
  if (!options.length) return { ok: false, error: 'La encuesta no tiene opciones.' }

  const raw = String(input ?? '').trim()
  if (!raw) return { ok: false, error: 'Falta la opcion por la que votar.' }

  const reaction = reactionToOption(raw)
  if (reaction >= 0 && reaction < options.length) {
    return { ok: true, index: reaction, option: options[reaction] }
  }

  if (/^\d+$/.test(raw)) {
    const index = Number(raw) - 1
    if (index >= 0 && index < options.length) {
      return { ok: true, index, option: options[index] }
    }
  }

  const wanted = normalizeOptionText(raw)
  if (!wanted) return { ok: false, error: 'Falta la opcion por la que votar.' }

  const normalized = options.map((option, index) => ({
    option,
    index,
    key: normalizeOptionText(option),
  }))

  const exact = normalized.filter((item) => item.key === wanted)
  if (exact.length === 1) return { ok: true, index: exact[0].index, option: exact[0].option }
  if (exact.length > 1) {
    return {
      ok: false,
      error: `Hay varias opciones que coinciden con "${raw}". Opciones: ${optionListText(options)}.`,
    }
  }

  if (wanted.length >= 2) {
    const partial = normalized.filter(
      (item) => item.key && (item.key.includes(wanted) || wanted.includes(item.key)),
    )
    if (partial.length === 1) {
      return { ok: true, index: partial[0].index, option: partial[0].option }
    }
    if (partial.length > 1) {
      return {
        ok: false,
        error: `La opcion "${raw}" es ambigua. Opciones: ${optionListText(options)}.`,
      }
    }
  }

  return {
    ok: false,
    error: `No encontre "${raw}" en la encuesta. Opciones: ${optionListText(options)}.`,
  }
}

// Numero legible para un JID (incluye LID cuando no hay mapeo a PN).
export function readableJid(jid) {
  const value = String(jid || '').trim()
  if (!value) return 'desconocido'
  const user = value.split('@')[0].split(':')[0]
  if (!user) return value
  return value.endsWith('@lid') ? `LID ${user}` : `+${user}`
}

// Variantes de un JID para buscarlo en member_stats: sin el sufijo :device y,
// cuando la misma persona aparece como LID o como numero, ambas formas.
function memberJidVariants(jid) {
  const value = String(jid || '').trim()
  if (!value) return []
  const at = value.indexOf('@')
  if (at <= 0) return [value]

  const user = value.slice(0, at).split(':')[0]
  const server = value.slice(at + 1)
  if (!user || !server) return [value]

  const variants = new Set([value, `${user}@${server}`])
  if (server === 'lid') variants.add(`${user}@s.whatsapp.net`)
  else if (server === 's.whatsapp.net') variants.add(`${user}@lid`)
  return [...variants]
}

export function memberNickname(chat, jid, alternatives = []) {
  if (!chat || !jid) return ''
  const extra = Array.isArray(alternatives) ? alternatives : [alternatives]
  const variants = [...new Set([jid, ...extra].flatMap(memberJidVariants))]
  if (!variants.length) return ''

  try {
    const placeholders = variants.map(() => '?').join(', ')
    const row = getDb()
      .prepare(
        `SELECT nickname FROM member_stats
         WHERE chat = ? AND nickname <> '' AND jid IN (${placeholders})
         ORDER BY last_seen DESC LIMIT 1`,
      )
      .get(String(chat), ...variants)
    return String(row?.nickname || '').trim()
  } catch {
    return ''
  }
}

// `option` puede ser el indice (base 0), la reaccion 1️⃣... o un numero como texto.
// Un solo voto por JID: votar de nuevo cambia la opcion.
export function castVote(pollId, voter, option, voterName = '') {
  const poll = getPoll(pollId)
  if (!poll) return { ok: false, error: 'No encontre la encuesta.' }
  if (poll.closed) return { ok: false, error: 'La encuesta ya esta cerrada.' }
  if (poll.closesAt <= Date.now()) return { ok: false, error: 'La encuesta ya vencio.' }

  let index = reactionToOption(option)
  if (index < 0) index = Number(option)
  if (!Number.isInteger(index) || index < 0 || index >= poll.options.length) {
    return { ok: false, error: 'Esa opcion no existe en la encuesta.' }
  }

  const who = String(voter || '').trim()
  if (!who) return { ok: false, error: 'No hay un votante valido.' }
  const name = String(voterName || '').trim()

  getDb()
    .prepare(
      'INSERT INTO poll_votes (poll_id, voter, voter_name, option, updated_at) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(poll_id, voter) DO UPDATE SET ' +
        'option = excluded.option, ' +
        "voter_name = CASE WHEN excluded.voter_name <> '' THEN excluded.voter_name ELSE poll_votes.voter_name END, " +
        'updated_at = excluded.updated_at',
    )
    .run(poll.id, who, name, index, new Date().toISOString())

  return { ok: true, pollId: poll.id, voter: who, voterName: name, option: index }
}

// El usuario desmarcó su voto en WhatsApp: se borra el voto previo para que el
// panel y los resultados reflejen exactamente lo que muestra WhatsApp.
export function removeVote(pollId, voter) {
  const poll = getPoll(pollId)
  if (!poll) return { ok: false, changes: 0 }
  const who = String(voter || '').trim()
  if (!who) return { ok: false, changes: 0 }

  const info = getDb()
    .prepare('DELETE FROM poll_votes WHERE poll_id = ? AND voter = ?')
    .run(poll.id, who)
  return { ok: true, changes: info.changes }
}

// Desglose por opción con conteo y votantes (jid + nombre visible).
export function pollVoteBreakdown(pollId) {
  const poll = getPoll(pollId)
  if (!poll) return []

  const rows = getDb()
    .prepare(
      'SELECT voter, voter_name, option FROM poll_votes WHERE poll_id = ? ' +
        'ORDER BY option, voter_name COLLATE NOCASE, voter',
    )
    .all(poll.id)

  return poll.options.map((option, index) => {
    const voters = rows
      .filter((row) => Number(row.option) === index)
      .map((row) => {
        const stored = String(row.voter_name || '').trim()
        // El voto del bot siempre se muestra como PixelBot, aunque su LID tenga
        // otro apodo en member_stats.
        const name =
          stored === 'PixelBot'
            ? 'PixelBot'
            : memberNickname(poll.chat, row.voter) || stored || readableJid(row.voter)
        return { jid: row.voter, name }
      })
    return { index, option, count: voters.length, voters }
  })
}

export function pollSnapshot(poll) {
  if (!poll) return null
  const votes = pollVoteBreakdown(poll.id)
  return {
    ...poll,
    votes,
    totalVotes: votes.reduce((sum, item) => sum + item.count, 0),
  }
}

export function openPollSnapshots() {
  return openPolls().map(pollSnapshot)
}

export function closePoll(id) {
  const numeric = Number(id)
  if (!Number.isInteger(numeric) || numeric <= 0) return { ok: false, changes: 0, error: 'Id invalido.' }

  const info = getDb().prepare('UPDATE polls SET closed = 1 WHERE id = ? AND closed = 0').run(numeric)
  if (!info.changes) return { ok: false, changes: 0, error: 'La encuesta ya estaba cerrada.' }
  return { ok: true, changes: info.changes }
}

export function pollResults(id) {
  const poll = getPoll(id)
  if (!poll) return null

  const counts = poll.options.map(() => 0)
  for (const row of getDb()
    .prepare('SELECT option, COUNT(*) AS n FROM poll_votes WHERE poll_id = ? GROUP BY option')
    .all(poll.id)) {
    const index = Number(row.option)
    if (Number.isInteger(index) && index >= 0 && index < counts.length) counts[index] = Number(row.n)
  }

  const total = counts.reduce((sum, n) => sum + n, 0)
  const max = total ? Math.max(...counts) : 0
  const winners = total ? counts.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0) : []

  const lines = [`📊 *Resultados — ${poll.question}*`, '']
  poll.options.forEach((option, index) => {
    const medal = winners.includes(index) ? ' 🏆' : ''
    lines.push(`${REACTION_EMOJIS[index] || `${index + 1}.`} ${option} — ${counts[index]} voto${counts[index] === 1 ? '' : 's'}${medal}`)
  })
  lines.push('', `Total: ${total} voto${total === 1 ? '' : 's'}`)
  if (winners.length) {
    lines.push(`Ganador${winners.length > 1 ? 'es' : ''}: *${winners.map((i) => poll.options[i]).join(', ')}* (${max})`)
  } else {
    lines.push('Sin ganador: no hubo votos.')
  }

  return { id: poll.id, question: poll.question, options: poll.options, counts, total, winners, text: lines.join('\n') }
}
