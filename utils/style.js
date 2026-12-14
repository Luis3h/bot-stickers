import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { extractEmojis } from './emoji.js'
import { getDb, kvGet, kvSet } from './db.js'
import { isBannedTic } from './tics.js'

const STYLE_KEY = 'style_profile'
const METRICS_KEY = 'style_metrics'

// Nueva estructura de base de datos SQLite
function getMemoryDb() {
  return getDb()
}

// Tablas del nuevo sistema de memoria (crearlas si no existen)
function initMemoryTables() {
  const db = getMemoryDb()
  // Crear tablas una por una para evitar errores de sintaxis
  db.exec(`CREATE TABLE IF NOT EXISTS ai_memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    relevance_score REAL NOT NULL DEFAULT 1.0,
    UNIQUE(chat_jid, type, value)
  )`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_memories_chat ON ai_memories(chat_jid)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_memories_relevance ON ai_memories(relevance_score DESC)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_memories_type ON ai_memories(type)`)

  db.exec(`CREATE TABLE IF NOT EXISTS ai_preferences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 1.0,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    UNIQUE(chat_jid, key)
  )`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_preferences_chat ON ai_preferences(chat_jid)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_preferences_key ON ai_preferences(key)`)

  db.exec(`CREATE TABLE IF NOT EXISTS ai_context_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    topic_tag TEXT,
    relevance_score REAL NOT NULL DEFAULT 1.0,
    usage_count INTEGER NOT NULL DEFAULT 0,
    last_used TEXT,
    snapshot_data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_context_chat ON ai_context_snapshots(chat_jid)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_context_relevance ON ai_context_snapshots(relevance_score DESC)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_context_topic ON ai_context_snapshots(topic_tag)`)

  db.exec(`CREATE TABLE IF NOT EXISTS ai_learning_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    total_messages INTEGER NOT NULL DEFAULT 0,
    unique_expressions INTEGER NOT NULL DEFAULT 0,
    unique_preferences INTEGER NOT NULL DEFAULT 0,
    last_learned_at TEXT,
    learning_rate REAL NOT NULL DEFAULT 1.0,
    UNIQUE(chat_jid)
  )`)

  // Limpia muletillas prohibidas que se hayan aprendido antes (ej. "uuu", "xd").
  try {
    const banned = db
      .prepare("SELECT id, value FROM ai_memories WHERE type = 'expression'")
      .all()
      .filter((row) => isBannedTic(row.value))
    const remove = db.prepare('DELETE FROM ai_memories WHERE id = ?')
    for (const row of banned) remove.run(row.id)
  } catch {
    // Si falla la limpieza no bloqueamos el arranque.
  }
}

// Inicializar tablas al cargar el módulo
initMemoryTables()

function emptyProfile() {
  return {
    version: 1,
    updatedAt: null,
    samples: [],
    stats: {
      messages: 0,
      avgLength: 0,
      lowercaseRate: 0,
      exclamationRate: 0,
      questionRate: 0,
      emojiRate: 0,
      laughRate: 0,
    },
    commonEmojis: [],
    commonExpressions: [],
    notes: [],
  }
}

function normalizeProfile(data) {
  if (!data || typeof data !== 'object') return emptyProfile()
  return {
    ...emptyProfile(),
    ...data,
    stats: { ...emptyProfile().stats, ...(data.stats || {}) },
  }
}

function emptyMetrics() {
  return {
    messages: 0,
    chars: 0,
    lowercase: 0,
    emojis: 0,
    laughs: 0,
    exclamations: 0,
    questions: 0,
  }
}

function readMetrics() {
  const saved = kvGet(METRICS_KEY, null)
  return saved && typeof saved === 'object' ? { ...emptyMetrics(), ...saved } : emptyMetrics()
}

// Metricas simples del registro del chat (sin guardar contenido de mensajes).
// Sirven para que el prompt sepa si escriben corto, en minusculas, con emojis, etc.
function bumpStyleMetrics(text) {
  const clean = String(text || '').trim()
  if (!clean) return

  const metrics = readMetrics()
  metrics.messages += 1
  metrics.chars += clean.length

  const letters = clean.replace(/[^a-záéíóúñü]/gi, '')
  if (letters && letters === letters.toLowerCase() && clean !== clean.toUpperCase()) {
    metrics.lowercase += 1
  }
  if (extractEmojis(clean).length) metrics.emojis += 1
  if (/\b(jaj\w*|jeje\w*|jiji\w*|jsjs\w*|xd+|lol|broma|carrilla)\b|😂|🤣|😅|💀/i.test(clean)) {
    metrics.laughs += 1
  }
  if (/[!¡]/.test(clean)) metrics.exclamations += 1
  if (/[?¿]/.test(clean)) metrics.questions += 1

  kvSet(METRICS_KEY, metrics)
}

// --- Funciones para acceder a la nueva base de datos ---

function getExpressions(chatJid) {
  const db = getMemoryDb()
  return db
    .prepare('SELECT value, count FROM ai_memories WHERE chat_jid = ? AND type = ? ORDER BY relevance_score DESC, count DESC')
    .all(chatJid, 'expression')
    .map((row) => ({ value: row.value, count: row.count }))
}

function getEmojis(chatJid) {
  const db = getMemoryDb()
  return db
    .prepare('SELECT value, count FROM ai_memories WHERE chat_jid = ? AND type = ? ORDER BY relevance_score DESC, count DESC')
    .all(chatJid, 'emoji')
    .map((row) => ({ value: row.value, count: row.count }))
}

function getPreferences(chatJid) {
  const db = getMemoryDb()
  return db
    .prepare('SELECT key, value, weight FROM ai_preferences WHERE chat_jid = ? ORDER BY weight DESC')
    .all(chatJid)
}

function getLearningStats(chatJid) {
  const db = getMemoryDb()
  return db
    .prepare('SELECT * FROM ai_learning_stats WHERE chat_jid = ?')
    .get(chatJid)
}

function updateLearningStats(chatJid, { totalMessages, uniqueExpressions, uniquePreferences }) {
  const db = getMemoryDb()
  const now = new Date().toISOString()
  const stats = getLearningStats(chatJid) || { id: null, chat_jid: chatJid, total_messages: 0, unique_expressions: 0, unique_preferences: 0, last_learned_at: now, learning_rate: 1.0 }

  const tMsg = totalMessages !== undefined ? totalMessages : (stats.total_messages || 0)
  const uExpr = uniqueExpressions !== undefined ? uniqueExpressions : (stats.unique_expressions || 0)
  const uPref = uniquePreferences !== undefined ? uniquePreferences : (stats.unique_preferences || 0)

  if (stats.id) {
    db.prepare(
      "UPDATE ai_learning_stats SET total_messages = ?, unique_expressions = ?, unique_preferences = ?, last_learned_at = ?, learning_rate = learning_rate + 0.1 WHERE id = ?"
    ).run(tMsg, uExpr, uPref, now, stats.id)
  } else {
    db.prepare(
      "INSERT INTO ai_learning_stats (chat_jid, total_messages, unique_expressions, unique_preferences, last_learned_at, learning_rate) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(chatJid, tMsg, uExpr, uPref, now, 1.0)
  }
}

// --- Funciones de aprendizaje incremental ---

function detectExpressions(text) {
  const found = []
  const lower = text.toLowerCase()

  const patterns = [
    /\b(jaj+a+|jeje+|jiji+|jsjs+|xd+|lol)\b/gi,
    /\b(wey|g[uü]ey|neta|no mames|nmms|nel|sim[oó]n|[oó]rale|[aá]ndale|chale|fierro|compa|carnal|vato|morra|morro|alv|chido|ching[oó]n|qu[eé] pedo|q pedo|qu[eé] onda|q onda|a poco|va|sale|[oó]rale va|c[aá]mara|mach[ií]n|gacho|culo|pedo)\b/gi,
    /\b(bro+|mano|parce|oe|pana|pues|listo|dale|aja|ajá|osea|o sea|en plan|literal|tipo|ok+|va+le)\b/gi,
    /\b(que mas|qué más|q mas|todo bien|bien o que|como vas|qué hubo|que hubo|que show|qué show)\b/gi,
  ]

  for (const re of patterns) {
    const matches = lower.match(re) || []
    for (const m of matches) found.push(m)
  }

  // also capture short repeated slang-like tokens (2-12 chars, letters)
  const words = lower.match(/[a-záéíóúñü]{2,12}/gi) || []
  for (const w of words) {
    if (/(.)\1{2,}/.test(w) && w.length <= 12) found.push(w) // elongations: noo, holaaa
  }

  return [...new Set(found)].filter((value) => !isBannedTic(value))
}

function isUsefulSample(text) {
  if (!text) return false
  if (text.length < 2 || text.length > 280) return false
  if (/^https?:\/\//i.test(text)) return false
  if (/^[.\-/]/.test(text)) return false // comandos
  return true
}

function bumpCount(map, key, amount = 1) {
  if (!key) return
  map.set(key, (map.get(key) || 0) + amount)
}

function topEntries(map, limit) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

function mergeTop(existing, incoming, limit) {
  const map = new Map()
  for (const item of existing || []) {
    if (!item) continue
    const value = typeof item === 'string' ? item : item.value
    const count = typeof item === 'object' && item ? Number(item.count) || 1 : 1
    if (value) map.set(value, count)
  }
  for (const item of incoming || []) {
    if (!item) continue
    const value = typeof item === 'string' ? item : item.value
    const count = typeof item === 'object' && item ? Number(item.count) || 1 : 1
    if (value) bumpCount(map, value, count)
  }
  return topEntries(map, limit)
}

// --- Aprendizaje incremental con detección de duplicados ---

export function learnFromText(text, meta = {}) {
  const clean = text.trim()
  if (!isUsefulSample(clean)) return getStyleProfile()

  // ignore bot commands / mentions-only noise
  const withoutMention = clean.replace(/@[\w.]+/g, '').trim()
  if (!isUsefulSample(withoutMention) && !extractEmojis(clean).length) return getStyleProfile()

  bumpStyleMetrics(withoutMention || clean)

  const db = getMemoryDb()
  const chatJid = meta.chatJid || 'global'
  const now = new Date().toISOString()

  // Obtener o crear estadísticas de aprendizaje
  let stats = db.prepare('SELECT * FROM ai_learning_stats WHERE chat_jid = ?').get(chatJid)
  if (!stats) {
    db.prepare(
      "INSERT INTO ai_learning_stats (chat_jid, total_messages, unique_expressions, unique_preferences, last_learned_at, learning_rate) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(chatJid, 0, 0, 0, now, 1.0)
    stats = { id: db.lastInsertRowid, chat_jid: chatJid, total_messages: 0, unique_expressions: 0, unique_preferences: 0, last_learned_at: now, learning_rate: 1.0 }
  }

  // Actualizar contador de mensajes
  const newTotal = (stats.total_messages || 0) + 1
  updateLearningStats(chatJid, { totalMessages: newTotal })

  // Detectar expresiones y emojis
  const expressions = detectExpressions(clean)
  const emojis = extractEmojis(clean)

  // Insertar/actualizar expresiones en ai_memories (con detección de duplicados y actualización de cuenta)
  for (const expr of expressions) {
    const existing = db
      .prepare('SELECT id, count, relevance_score FROM ai_memories WHERE chat_jid = ? AND type = ? AND value = ?')
      .get(chatJid, 'expression', expr)

    if (existing) {
      // Actualizar existente: incrementar cuenta y relevancia
      const newCount = existing.count + 1
      const newRelevance = Math.min(1.0, existing.relevance_score + 0.05)
      db.prepare(
        "UPDATE ai_memories SET count = ?, relevance_score = ?, last_seen = ? WHERE id = ?"
      ).run(newCount, newRelevance, now, existing.id)
    } else {
      // Insertar nuevo
      db.prepare(
        "INSERT INTO ai_memories (chat_jid, type, value, count, first_seen, last_seen, relevance_score) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(chatJid, 'expression', expr, 1, now, now, 1.0)
    }
    // Actualizar estadísticas
    const uniqueExprs = (stats.unique_expressions || 0) + 1
    updateLearningStats(chatJid, { uniqueExpressions: uniqueExprs })
  }

  // Insertar/actualizar emojis en ai_memories
  for (const emoji of emojis) {
    const existing = db
      .prepare('SELECT id, count, relevance_score FROM ai_memories WHERE chat_jid = ? AND type = ? AND value = ?')
      .get(chatJid, 'emoji', emoji)

    if (existing) {
      const newCount = existing.count + 1
      const newRelevance = Math.min(1.0, existing.relevance_score + 0.05)
      db.prepare(
        "UPDATE ai_memories SET count = ?, relevance_score = ?, last_seen = ? WHERE id = ?"
      ).run(newCount, newRelevance, now, existing.id)
    } else {
      db.prepare(
        "INSERT INTO ai_memories (chat_jid, type, value, count, first_seen, last_seen, relevance_score) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(chatJid, 'emoji', emoji, 1, now, now, 1.0)
    }
  }

  // Manejar preferencias/Notas del usuario
  const lower = clean.toLowerCase()
  const letters = lower.replace(/[^a-záéíóúñü]/gi, '')
  const isMostlyLower = letters ? letters === letters.toLowerCase() && clean !== clean.toUpperCase() : false

  // Guardar preferencias detectadas
  if (isMostlyLower) {
    const existingPref = db.prepare('SELECT id, weight FROM ai_preferences WHERE chat_jid = ? AND key = ?').get(chatJid, 'lowercase_style')
    if (existingPref) {
      db.prepare('UPDATE ai_preferences SET weight = ?, last_seen = ? WHERE id = ?').run(
        Math.min(5.0, existingPref.weight + 0.2),
        now,
        existingPref.id
      )
    } else {
      db.prepare(
        "INSERT INTO ai_preferences (chat_jid, key, value, weight, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(chatJid, 'lowercase_style', 'escribe en minúsculas', 1.0, now, now)
    }
  }

  // Retornar perfil actualizado consultando la nueva DB
  return getStyleProfile()
}

// --- Recuperación selectiva de contexto para la IA ---

export function getStyleProfile() {
  const db = getMemoryDb()

  const stats = db.prepare('SELECT * FROM ai_learning_stats WHERE chat_jid = ?').get('global')

  const expressions = db
    .prepare('SELECT value, count, relevance_score FROM ai_memories WHERE type = ? ORDER BY relevance_score DESC, count DESC LIMIT 40')
    .all('expression')
    .map((row) => ({ value: row.value, count: row.count, relevance: row.relevance_score }))
    .filter((row) => !isBannedTic(row.value))

  const emojis = db
    .prepare('SELECT value, count FROM ai_memories WHERE type = ? ORDER BY count DESC LIMIT 20')
    .all('emoji')
    .map((row) => ({ value: row.value, count: row.count }))

  const preferences = db
    .prepare('SELECT key, value, weight FROM ai_preferences ORDER BY weight DESC LIMIT 10')
    .all()
    .map((row) => ({ key: row.key, value: row.value, weight: row.weight }))

  const metrics = readMetrics()
  const observed = Number(metrics.messages) || 0
  const learned = Number(stats?.total_messages) || 0
  const profile = emptyProfile()
  profile.updatedAt = new Date().toISOString()
  profile.stats = {
    messages: learned || observed,
    total_messages: learned || observed,
    unique_expressions: stats?.unique_expressions || 0,
    unique_preferences: stats?.unique_preferences || 0,
    avgLength: observed ? Math.round(metrics.chars / observed) : 0,
    lowercaseRate: observed ? metrics.lowercase / observed : 0,
    emojiRate: observed ? metrics.emojis / observed : 0,
    laughRate: observed ? metrics.laughs / observed : 0,
    exclamationRate: observed ? metrics.exclamations / observed : 0,
    questionRate: observed ? metrics.questions / observed : 0,
  }
  profile.commonExpressions = expressions
  profile.commonEmojis = emojis

  const notes = []
  if ((stats?.total_messages || 0) < 3) {
    notes.push('Aun estoy aprendiendo como hablan en este chat.')
  }
  if (observed >= 3) {
    const avg = Math.round(metrics.chars / observed)
    if (avg <= 28) notes.push('Escriben mensajes cortos.')
    else if (avg >= 90) notes.push('Escriben mensajes largos.')
    if (metrics.lowercase / observed >= 0.6) notes.push('Suelen escribir en minusculas.')
    if (metrics.emojis / observed >= 0.3) notes.push('Usan emojis seguido.')
    if (metrics.laughs / observed >= 0.2) notes.push('Se rien seguido.')
  }
  if (preferences.some((p) => p.key === 'lowercase_style') && !notes.includes('Suelen escribir en minusculas.')) {
    notes.push('Suelen escribir en minusculas.')
  }
  profile.notes = notes

  return profile
}

export function getStylePrompt() {
  const profile = getStyleProfile()
  const metrics = readMetrics()
  const stats = profile.stats || {}
  const totalMessages = Number(metrics.messages) || Number(stats.messages) || 0
  if (!totalMessages) return ''

  const n = Math.max(1, Number(metrics.messages) || totalMessages)
  const traits = []
  const avg = Math.round((metrics.chars || 0) / n)
  if (avg > 0 && avg <= 28) traits.push('mensajes cortos')
  else if (avg >= 90) traits.push('mensajes largos')
  if ((metrics.lowercase || 0) / n >= 0.6) traits.push('minusculas')
  if ((metrics.emojis || 0) / n >= 0.3) traits.push('emojis')
  if ((metrics.laughs || 0) / n >= 0.2) traits.push('risas')
  if ((metrics.exclamations || 0) / n >= 0.3) traits.push('exclamaciones')
  if ((metrics.questions || 0) / n >= 0.4) traits.push('preguntas')

  const parts = ['Perfil del chat (modo camaleon: imita el registro, no el contenido):']
  if (traits.length) parts.push(`Registro: ${traits.join(', ')}.`)

  const expressions = (profile.commonExpressions || [])
    .map((item) => item.value)
    .filter((value) => value && !isBannedTic(value))
    .slice(0, 8)
  if (expressions.length) {
    parts.push(`Slang que aparece en el chat: ${expressions.join(', ')} (no lo repitas como muletilla; usalo solo si cae natural).`)
  }

  return parts.join('\n')
}

export function resetStyleProfile() {
  const db = getMemoryDb()
  const profile = emptyProfile()
  try {
    // Limpiar tablas de memoria pero mantener estructura
    db.prepare("DELETE FROM ai_memories").run()
    db.prepare("DELETE FROM ai_preferences").run()
    db.prepare("DELETE FROM ai_context_snapshots").run()
    db.prepare("DELETE FROM ai_learning_stats").run()
    // Restablecer versión y metricas del registro
    db.prepare("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)").run("ai_memory_schema_version", "2.0")
    db.prepare("DELETE FROM kv WHERE key = ?").run(STYLE_KEY)
    kvSet(METRICS_KEY, emptyMetrics())
  } catch (error) {
    console.log(`[STYLE] No pude reiniciar el estilo: ${error.message}`)
  }
  return profile
}

export function styleFilePath() {
  return `${config.paths.db} (kv:${STYLE_KEY} + SQLite)`
}

// --- Funciones de compactación y priorización ---

function computeRelevanceScore(db, chatJid, type, value) {
  const row = db
    .prepare('SELECT count, first_seen, last_seen, relevance_score FROM ai_memories WHERE chat_jid = ? AND type = ? AND value = ?')
    .get(chatJid, type, value)

  if (!row) return 0

  // Factores de relevancia:
  // 1. Frecuencia (count): más mensajes = más relevante
  // 2. Recencia (last_seen): más reciente = más relevante
  // 3. Edad (first_seen): más antiguo = más relevante (forma parte de la historia)
  
  const now = Date.now()
  const daysSinceFirst = (now - new Date(row.first_seen).getTime()) / (1000 * 60 * 60 * 24)
  const daysSinceLast = (now - new Date(row.last_seen).getTime()) / (1000 * 60 * 60 * 24)
  
  // Fórmula: relevancia base * (frecuencia + factor de recencia)
  const freqFactor = Math.min(10, (row.count || 0) / Math.max(1, stats?.total_messages || 1) * 100)
  const recencyFactor = Math.max(0, 10 - daysSinceLast / 30) // más relevante si fue reciente
  const ageFactor = Math.max(0, 10 - daysSinceFirst / 90) // históricamente importante si lleva mucho tiempo
  
  return Math.min(10, freqFactor + recencyFactor + ageFactor)
}

function pruneMemories(chatJid, maxEntries = 5000) {
  const db = getMemoryDb()
  
  // Obtener estadísticas para decidir qué mantener
  const stats = db.prepare('SELECT total_messages FROM ai_learning_stats WHERE chat_jid = ?').get(chatJid)
  const totalMsgs = stats ? stats.total_messages : 0
  
  // Si hay pocos mensajes, no es necesario prune
  if (totalMsgs < 100) return

  // Para ai_memories: mantener las entradas más relevantes
  // Eliminar entradas con score de relevancia bajo y baja frecuencia
  const toDelete = db.prepare(`
    SELECT id FROM ai_memories 
    WHERE chat_jid = ? AND relevance_score < 1.5 AND count < 3
    ORDER BY relevance_score ASC, count ASC
    LIMIT ?
  `).all(chatJid, Math.max(0, (totalEntries || 5000) - 1000))

  if (toDelete.length > 0) {
    const ids = toDelete.map((r) => r.id)
    db.prepare(`DELETE FROM ai_memories WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids)
  }

  // Para ai_preferences: similar lógica
  const prefToDelete = db.prepare(`
    SELECT id FROM ai_preferences 
    WHERE chat_jid = ? AND weight < 1.5
    ORDER BY weight ASC
    LIMIT ?
  `).all(chatJid, 100)

  if (prefToDelete.length > 0) {
    const ids = prefToDelete.map((r) => r.id)
    db.prepare(`DELETE FROM ai_preferences WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids)
  }

  // Actualizar contador de expresiones únicas
  const exprCount = db.prepare('SELECT COUNT(DISTINCT value) as cnt FROM ai_memories WHERE chat_jid = ? AND type = ?').get(chatJid, 'expression')
  updateLearningStats(chatJid, { uniqueExpressions: exprCount?.cnt || 0 })

  console.log(`[MEMORY] Prune completed: removed entries to keep under ${maxEntries} limit`)
}

function cleanupOldSnapshots(days = 30) {
  const db = getMemoryDb()
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

  const old = db.prepare('SELECT id FROM ai_context_snapshots WHERE created_at < ?').all(cutoff)
  if (old.length > 0) {
    const ids = old.map((r) => r.id)
    db.prepare(`DELETE FROM ai_context_snapshots WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    console.log(`[MEMORY] Cleaned up ${old.length} old snapshots older than ${days} days`)
  }
}

// --- Recuperación de contexto para la IA ---

export function getContextForAI(chatJid = 'global') {
  const db = getMemoryDb()
  const parts = []

  // 1. Obtener estilo aprendido
  const profile = getStyleProfile()
  const stats = profile.stats || {}

  if (stats.messages && stats.messages > 0) {
    parts.push(`--- Estilo aprendido de ${stats.messages} mensajes ---`)

    // Expresiones frecuentes
    const exprs = db.prepare('SELECT value, count FROM ai_memories WHERE chat_jid = ? AND type = ? ORDER BY count DESC LIMIT 8').all(chatJid, 'expression')
      .filter((row) => !isBannedTic(row.value))
    if (exprs.length > 0) {
      const exprList = exprs.map((e) => `${e.value} (${e.count}x)`).join(', ')
      parts.push(`Expresiones: ${exprList}`)
    }

    // Emojis
    const emojis = db.prepare('SELECT value, count FROM ai_memories WHERE chat_jid = ? AND type = ? ORDER BY count DESC LIMIT 8').all(chatJid, 'emoji')
    if (emojis.length > 0) {
      const emojiList = emojis.map((e) => `${e.value} (${e.count}x)`).join(', ')
      parts.push(`Emojis: ${emojiList}`)
    }

    // Preferencias
    const prefs = db.prepare('SELECT key, value FROM ai_preferences WHERE chat_jid = ? ORDER BY weight DESC LIMIT 5').all(chatJid)
    if (prefs.length > 0) {
      const prefList = prefs.map((p) => `${p.key}: ${p.value}`).join(' | ')
      parts.push(`Preferencias: ${prefList}`)
    }
  }

  // 2. Obtener contexto de snapshots recientes
  const snapshots = db.prepare('SELECT snapshot_data, topic_tag, relevance_score FROM ai_context_snapshots WHERE chat_jid = ? ORDER BY relevance_score DESC LIMIT 3').all(chatJid)
  if (snapshots.length > 0) {
    parts.push('--- Contexto reciente ---')
    for (const snap of snapshots) {
      const data = JSON.parse(snap.snapshot_data)
      const topic = snap.topic_tag || 'general'
      parts.push(`[${topic}] ${JSON.stringify(data).slice(0, 200)}`)
    }
  }

  return parts.join('\n')
}