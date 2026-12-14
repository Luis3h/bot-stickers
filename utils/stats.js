import config from '../config.js'
import { getDb } from './db.js'

function enabled() {
  return config.stats?.enabled !== false
}

function now() {
  return new Date().toISOString()
}

export function recordMessage(chat, sender, nickname = '') {
  if (!enabled() || !chat || !sender) return
  getDb()
    .prepare(
      `INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen)
       VALUES (?, ?, 1, 0, 0, ?, ?)
       ON CONFLICT(chat, jid) DO UPDATE SET
         messages = messages + 1,
         nickname = CASE WHEN excluded.nickname <> '' THEN excluded.nickname ELSE member_stats.nickname END,
         last_seen = excluded.last_seen`,
    )
    .run(String(chat), String(sender), String(nickname || '').slice(0, 80), now())
}

export function recordCommand(chat, sender, name, ok = true) {
  if (!enabled() || !chat || !sender || !name) return
  const db = getDb()
  db.transaction(() => {
    db.prepare(
      `INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen)
       VALUES (?, ?, 0, 1, 0, '', ?)
       ON CONFLICT(chat, jid) DO UPDATE SET
         commands = commands + 1,
         last_seen = excluded.last_seen`,
    ).run(String(chat), String(sender), now())

    if (ok) {
      db.prepare(
        `INSERT INTO command_stats (chat, name, count) VALUES (?, ?, 1)
         ON CONFLICT(chat, name) DO UPDATE SET count = count + 1`,
      ).run(String(chat), String(name))
    }
  })()
}

export function recordSticker(chat, sender) {
  if (!enabled() || !chat || !sender) return
  getDb()
    .prepare(
      `INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen)
       VALUES (?, ?, 0, 0, 1, '', ?)
       ON CONFLICT(chat, jid) DO UPDATE SET
         stickers = stickers + 1,
         last_seen = excluded.last_seen`,
    )
    .run(String(chat), String(sender), now())
}

export function statsSnapshot(chat) {
  const db = getDb()
  const where = chat ? 'WHERE chat = ?' : ''
  const args = chat ? [String(chat)] : []

  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(messages), 0) AS messages,
              COALESCE(SUM(commands), 0) AS commands,
              COALESCE(SUM(stickers), 0) AS stickers,
              COUNT(*) AS members
       FROM member_stats ${where}`,
    )
    .get(...args)

  const topCommands = db
    .prepare(`SELECT name, count FROM command_stats ${where} ORDER BY count DESC LIMIT 8`)
    .all(...args)

  const topMembers = db
    .prepare(
      `SELECT jid, nickname, messages, commands, stickers, last_seen
       FROM member_stats ${where} ORDER BY messages DESC, commands DESC LIMIT 8`,
    )
    .all(...args)

  return { totals, topCommands, topMembers }
}

export function memberProfile(chat, jid) {
  return (
    getDb()
      .prepare(
        `SELECT jid, nickname, messages, commands, stickers, last_seen
         FROM member_stats WHERE chat = ? AND jid = ?`,
      )
      .get(String(chat), String(jid)) || null
  )
}

// Contexto corto para el prompt de la IA: apodos reales del grupo, sin contenido de mensajes.
export function groupContext(chat) {
  if (!enabled() || config.stats?.shareWithAI === false) return ''
  const rows = getDb()
    .prepare(
      `SELECT nickname FROM member_stats
       WHERE chat = ? AND nickname <> '' ORDER BY messages DESC, last_seen DESC LIMIT 5`,
    )
    .all(String(chat))
  const names = rows.map((row) => row.nickname).filter(Boolean)
  if (!names.length) return ''
  return `Apodos que ha visto en este grupo: ${names.join(', ')}.`
}
