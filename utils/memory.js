import fs from 'node:fs'
import config from '../config.js'
import { getDb, kvGet, kvSet } from './db.js'

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

function memoryLimits() {
  const ai = config.ai || {}
  // Valores muy altos para aprendizaje ilimitado (solo limitado por espacio en disco)
  return {
    maxTurns: Number.isFinite(Number(ai.memoryTurns)) ? Number(ai.memoryTurns) : 10000,
    maxChars: Number(ai.historyMaxChars) || 50000,
    maxChats: Number(ai.memoryMaxChats) || 1000,
    maxBytes: Number(ai.memoryMaxBytes) || 300 * 1024 * 1024, // 300MB
  }
}

function dbFileSize() {
  try {
    return fs.statSync(config.paths.db).size
  } catch {
    return 0
  }
}

// Espacio realmente ocupado por la base: paginas en uso (sin las que estan en la
// lista libre). El tamano del archivo no sirve porque un DELETE no lo reduce.
function dbUsedBytes() {
  const db = getDb()
  const pageCount = Number(db.pragma('page_count', { simple: true })) || 0
  const freePages = Number(db.pragma('freelist_count', { simple: true })) || 0
  const pageSize = Number(db.pragma('page_size', { simple: true })) || 0
  return Math.max(0, pageCount - freePages) * pageSize
}

function pruneHistory(jid) {
  const db = getDb()
  const { maxTurns, maxChars } = memoryLimits()
  const keep = Math.max(0, maxTurns) * 2
  const rows = db.prepare('SELECT id, content FROM chat_history WHERE jid = ? ORDER BY id').all(jid)

  const remove = []
  for (let i = 0; i < rows.length - keep; i += 1) remove.push(rows[i].id)

  let total = rows.slice(-keep).reduce((sum, row) => sum + String(row.content || '').length, 0)
  const survivors = rows.slice(-keep)
  let index = 0
  while (survivors.length - index > 2 && total > maxChars) {
    total -= String(survivors[index].content || '').length
    remove.push(survivors[index].id)
    index += 1
  }
  if (survivors.length - index === 1 && total > maxChars) {
    remove.push(survivors[index].id)
  }

  if (remove.length) {
    const del = db.prepare('DELETE FROM chat_history WHERE id = ?')
    for (const id of remove) del.run(id)
  }
}

function pruneChats() {
  const db = getDb()
  const { maxChats, maxBytes } = memoryLimits()
  const oldestChats = () =>
    db
      .prepare(
        'SELECT jid, MAX(created_at) AS updated_at FROM chat_history GROUP BY jid ORDER BY updated_at ASC',
      )
      .all()

  const remove = (jid) => db.prepare('DELETE FROM chat_history WHERE jid = ?').run(jid)

  let chats = oldestChats()
  const excess = chats.length - Math.max(0, maxChats)
  for (let i = 0; i < excess; i += 1) remove(chats[i].jid)

  chats = oldestChats()
  // Nunca se borra el chat mas reciente por presupuesto: si otras tablas ya
  // superan el limite, borrar historial no baja el uso y se perderia todo.
  for (let i = 0; i < chats.length - 1; i += 1) {
    if (dbUsedBytes() <= maxBytes) break

    const before = dbUsedBytes()
    remove(chats[i].jid)
    // Un DELETE que no libera paginas no reduce el uso: seguir solo perderia historial.
    if (dbUsedBytes() >= before) break
  }
}

// Se llama desde ia.js; el argumento es el archivo JSON viejo y ya no se usa.
export function initMemory() {
  getDb()
  return getMemory()
}

export function getMemory() {
  const db = getDb()
  const chats = {}
  for (const row of db.prepare('SELECT jid, role, content FROM chat_history ORDER BY id').all()) {
    if (!chats[row.jid]) chats[row.jid] = { history: [] }
    chats[row.jid].history.push({ role: row.role, content: row.content })
  }
  return {
    version: 1,
    creator: clone(kvGet('creator', null)),
    evil: kvGet('evil', false) === true,
    paused: getPaused(),
    chats,
  }
}

// Corte de personalidad: guarda el id mas alto del historial al cambiar
// entre modo normal y Evil. Las respuestas del bot anteriores al corte se
// omiten del contexto para que no arrastre el tono del modo anterior.
const PERSONALITY_CUT_KEY = 'personality_cut'

export function personalityCutId() {
  return Number(kvGet(PERSONALITY_CUT_KEY, 0)) || 0
}

export function getChatHistory(key) {
  if (!key) return []
  const { maxTurns, maxChars } = memoryLimits()
  if (maxTurns <= 0) return []

  const cut = personalityCutId()
  const rows = getDb()
    .prepare(
      'SELECT role, content FROM chat_history WHERE jid = ? AND (role <> ? OR id > ?) ORDER BY id DESC LIMIT ?',
    )
    .all(key, 'assistant', cut, Math.max(0, maxTurns) * 2)
    .reverse()
    .map((row) => ({ role: row.role, content: row.content }))

  let total = rows.reduce((sum, row) => sum + String(row.content || '').length, 0)
  while (rows.length > 2 && total > maxChars) {
    total -= String(rows[0].content || '').length
    rows.shift()
  }
  return rows
}

export function getCreator() {
  return clone(kvGet('creator', null))
}

export function setCreator(info) {
  kvSet('creator', info && typeof info === 'object' ? clone(info) : null)
  return getCreator()
}

// Modo malvado / personalidad evil. Una sola bandera GLOBAL controla las dos
// caras del comando: el trato sin privilegios al creador y la personalidad
// pesada que insulta siguiendo la vibra del grupo. Solo .onEvil/.offEvil la
// cambian; al apagarla, todos (incluido el creador) vuelven al trato normal.
export function getEvilMode() {
  return kvGet('evil', false) === true
}

export function setEvilMode(enabled) {
  const value = Boolean(enabled)
  kvSet('evil', value)
  // Marca el cambio de personalidad: lo que el bot respondio antes de este
  // punto deja de entrar al prompt (los mensajes de los usuarios se conservan).
  const maxId = getDb().prepare('SELECT COALESCE(MAX(id), 0) AS id FROM chat_history').get()?.id || 0
  kvSet(PERSONALITY_CUT_KEY, Number(maxId) || 0)
  return getEvilMode()
}

export function getPaused() {
  return kvGet('paused', false) === true
}

export function setPaused(enabled) {
  kvSet('paused', Boolean(enabled))
  return getPaused()
}

// Limpieza completa de la memoria de la IA: borra el historial de chats y
// resetea el estado runtime (evil, paused) y el creador a los valores de factory.
export function clearChatHistory() {
  const db = getDb()
  const result = db.prepare('DELETE FROM chat_history').run()
  return { deleted: result.changes }
}

export function resetMemory() {
  const cleared = clearChatHistory()
  setEvilMode(false)
  setPaused(false)
  const ai = config.ai || {}
  const creatorName = ai.creatorName || 'Creador'
  const creatorJid = (Array.isArray(ai.creatorJids) && ai.creatorJids[0]) || ai.creatorJid || ''
  setCreator({
    name: creatorName,
    jid: creatorJid,
    role: 'creador/owner del bot',
    rememberedAt: new Date().toISOString(),
  })
  return {
    cleared,
    creator: getCreator(),
    evil: getEvilMode(),
    paused: getPaused(),
  }
}

export function pushTurn(key, user, assistant) {
  if (!key) return
  const { maxTurns } = memoryLimits()
  if (maxTurns <= 0) return

  const db = getDb()
  const insert = db.prepare(
    'INSERT INTO chat_history (jid, role, content, created_at) VALUES (?, ?, ?, ?)',
  )
  const now = new Date().toISOString()
  db.transaction(() => {
    insert.run(key, 'user', String(user || ''), now)
    insert.run(key, 'assistant', String(assistant || ''), now)
    pruneHistory(key)
    pruneChats()
  })()
}

export function memoryStats() {
  const db = getDb()
  const chats = db.prepare('SELECT COUNT(DISTINCT jid) AS chats, COUNT(*) AS messages FROM chat_history').get()
  return {
    path: config.paths.db,
    bytes: dbFileSize(),
    chats: chats?.chats || 0,
    historyMessages: chats?.messages || 0,
    creator: Boolean(kvGet('creator', null)),
    evil: kvGet('evil', false) === true,
    paused: getPaused(),
  }
}
