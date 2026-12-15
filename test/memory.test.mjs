import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import config from '../config.js'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-memory-test-'))
const dbFile = path.join(tmpDir, 'test.sqlite')

const seed = new Database(dbFile)
seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
seed.close()

const { initDb, closeDb } = await import('../utils/db.js')
const { clearChatHistory, getChatHistory, getEvilMode, pushTurn, resetMemory, setEvilMode } =
  await import('../utils/memory.js')

const db = initDb(dbFile)

after(() => {
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

test('clearChatHistory borra el historial de chats', () => {
  pushTurn('jid@test', 'hola', 'jajaja')
  assert.equal(getChatHistory('jid@test').length, 2)

  const result = clearChatHistory()
  assert.equal(result.deleted, 2)
  assert.equal(getChatHistory('jid@test').length, 0)
})

test('resetMemory: limpia historial y resetea estado a factory', () => {
  pushTurn('jid2@test', 'hola', 'jajaja')

  const result = resetMemory()
  assert.equal(result.cleared.deleted, 2)
  assert.equal(getChatHistory('jid2@test').length, 0)
  assert.equal(result.evil, false)
  assert.equal(result.paused, false)
  assert.equal(result.creator?.role, 'creador/owner del bot')
})

test('cambiar de modo corta las respuestas del bot anteriores al cambio', () => {
  pushTurn('jid-cut@test', 'hola', 'respuesta normal vieja')
  setEvilMode(true)
  pushTurn('jid-cut@test', 'ya?', 'respuesta evil')
  setEvilMode(false)
  pushTurn('jid-cut@test', 'sigue', 'respuesta normal nueva')

  const history = getChatHistory('jid-cut@test').map((turn) => turn.content)
  assert.ok(!history.includes('respuesta evil'))
  assert.ok(!history.includes('respuesta normal vieja'))
  assert.ok(history.includes('respuesta normal nueva'))
  // Los mensajes de los usuarios se conservan para no perder el hilo.
  assert.ok(history.includes('hola'))
  assert.ok(history.includes('ya?'))
})

test('pruneChats no borra todo el historial reciente cuando otras tablas superan maxBytes', () => {
  const original = config.ai.memoryMaxBytes

  try {
    // Otra tabla ocupa mas que el limite por si sola.
    db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(
      'prune-filler',
      'x'.repeat(512 * 1024),
    )
    db.pragma('wal_checkpoint(TRUNCATE)')

    pushTurn('viejo-prune@test', 'hola viejo', 'respuesta vieja')
    pushTurn('reciente-prune@test', 'hola reciente', 'respuesta reciente')

    config.ai.memoryMaxBytes = 64 * 1024
    // El push dispara pruneChats con el limite chico.
    pushTurn('reciente-prune@test', 'ultimo', 'ultima respuesta')

    assert.equal(getChatHistory('reciente-prune@test').length, 4)
  } finally {
    config.ai.memoryMaxBytes = original
  }
})

test('offEvil apaga el modo y la IA deja de inyectar el prompt Evil', async () => {
  setEvilMode(true)
  const ia = await import('../commands/ia.js')
  assert.notEqual(ia.evilPromptLine(getEvilMode()), '')

  const offEvil = (await import('../commands/offevil.js')).default
  const replies = []
  const ctx = {
    sock: { user: { id: 'bot@s.whatsapp.net' } },
    message: {
      key: { fromMe: true, remoteJid: 'jid-off@test', id: 'off-1' },
      message: { conversation: '.offEvil' },
    },
    reply: async (text) => {
      replies.push(text)
    },
  }

  await offEvil.run(ctx)

  assert.equal(getEvilMode(), false)
  assert.equal(ia.evilPromptLine(getEvilMode()), '')
  assert.match(replies[0], /MODO MALVADO DESACTIVADO/)
})
