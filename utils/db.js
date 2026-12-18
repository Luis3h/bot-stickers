import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import config from '../config.js'

let db = null

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS chat_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jid TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_history_jid_idx ON chat_history(jid, id);

CREATE TABLE IF NOT EXISTS group_settings (
  jid TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);



CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat TEXT NOT NULL,
  creator TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  message_id TEXT,
  closes_at INTEGER NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS poll_votes (
  poll_id INTEGER NOT NULL,
  voter TEXT NOT NULL,
  voter_name TEXT NOT NULL DEFAULT '',
  option INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (poll_id, voter)
);

CREATE TABLE IF NOT EXISTS member_stats (
  chat TEXT NOT NULL,
  jid TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0,
  commands INTEGER NOT NULL DEFAULT 0,
  stickers INTEGER NOT NULL DEFAULT 0,
  nickname TEXT NOT NULL DEFAULT '',
  last_seen TEXT NOT NULL,
  PRIMARY KEY (chat, jid)
);

CREATE TABLE IF NOT EXISTS command_stats (
  chat TEXT NOT NULL,
  name TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat, name)
);
`

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// Bases de datos creadas antes de una columna nueva: se agrega sin perder datos.
function ensureColumns(database) {
  const columns = new Set(
    database
      .prepare('PRAGMA table_info(poll_votes)')
      .all()
      .map((column) => column.name),
  )
  if (!columns.has('voter_name')) {
    database.exec("ALTER TABLE poll_votes ADD COLUMN voter_name TEXT NOT NULL DEFAULT ''")
  }
}

// Importa una sola vez los archivos JSON que usaba el bot antes de SQLite.
// No se borran: quedan como respaldo por si hay que volver atras.
function migrateLegacy(database) {
  if (database.prepare('SELECT value FROM kv WHERE key = ?').get('legacy_migrated_v1')) return

  const now = new Date().toISOString()
  const insertKv = (key, value) =>
    database.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(key, JSON.stringify(value))
  const insertTurn = database.prepare(
    'INSERT INTO chat_history (jid, role, content, created_at) VALUES (?, ?, ?, ?)',
  )
  const insertGroup = database.prepare(
    'INSERT OR REPLACE INTO group_settings (jid, data, updated_at) VALUES (?, ?, ?)',
  )

  const migrate = database.transaction(() => {
    const memory = readJson(config.paths.memory)
    if (memory && typeof memory === 'object') {
      if (memory.creator && typeof memory.creator === 'object') {
        insertKv('creator', memory.creator)
      }
      insertKv('evil', memory.evil === true)
      insertKv('paused', false)

      for (const [jid, chat] of Object.entries(memory.chats || {})) {
        const history = Array.isArray(chat?.history) ? chat.history : []
        for (const turn of history) {
          if (!turn || typeof turn.content !== 'string') continue
          insertTurn.run(jid, turn.role === 'assistant' ? 'assistant' : 'user', turn.content, chat.updatedAt || now)
        }
      }
    } else {
      insertKv('evil', false)
      insertKv('paused', false)
    }

    const groups = readJson(config.paths.groups)
    if (groups && typeof groups === 'object') {
      for (const [jid, settings] of Object.entries(groups)) {
        if (!settings || typeof settings !== 'object') continue
        insertGroup.run(jid, JSON.stringify(settings), settings.updatedAt || now)
      }
    }

    insertKv('legacy_migrated_v1', true)
  })

  migrate()
}

export function initDb(filePath = config.paths.db) {
  if (db) return db

  const target = filePath || path.join(config.paths.root, 'data', 'pixelbot.sqlite')
  fs.mkdirSync(path.dirname(target), { recursive: true })

  // La base se abre en local y solo se publica si quedó lista: si el archivo
  // está corrupto, no dejamos un handle roto en el singleton (ni el archivo
  // bloqueado) para que el siguiente intento pueda reintentar o recuperarse.
  const opened = new Database(target)
  try {
    opened.pragma('journal_mode = WAL')
    opened.pragma('busy_timeout = 5000')
    opened.pragma('foreign_keys = ON')
    opened.exec(SCHEMA)
    ensureColumns(opened)
    // WhatsApp descarta los votos fromMe de dispositivos vinculados: cualquier
    // fila vieja del bot es un fantasma que nunca existió en la encuesta real.
    opened.prepare("DELETE FROM poll_votes WHERE voter_name = 'PixelBot'").run()
    migrateLegacy(opened)
  } catch (error) {
    try {
      opened.close()
    } catch {}
    throw error
  }

  db = opened
  return db
}

export function getDb() {
  return db || initDb()
}

export function closeDb() {
  if (!db) return
  try {
    db.close()
  } finally {
    db = null
  }
}

export function kvGet(key, fallback = null) {
  const row = getDb().prepare('SELECT value FROM kv WHERE key = ?').get(String(key))
  if (!row) return fallback
  try {
    return JSON.parse(row.value)
  } catch {
    return row.value
  }
}

export function kvSet(key, value) {
  getDb()
    .prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)')
    .run(String(key), JSON.stringify(value ?? null))
  return value
}

