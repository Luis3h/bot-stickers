import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-db-test-'))
const dbFile = path.join(tmpDir, 'test.sqlite')

// Sembramos la marca de migración para que initDb() no corra la migración
// legacy sobre los JSON reales de data/ (ni dependa de su estado).
const seed = new Database(dbFile)
seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
seed.close()

const { initDb, getDb, kvSet, kvGet, closeDb } = await import('../utils/db.js')
const { statsSnapshot } = await import('../utils/stats.js')

const db = initDb(dbFile)

after(() => {
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

test('initDb(rutaTemporal) crea el archivo y el esquema', () => {
  assert.equal(fs.existsSync(dbFile), true)
  assert.equal(getDb(), db)
  for (const table of ['kv', 'member_stats', 'command_stats', 'chat_history']) {
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table), table)
  }
})

test('kvSet / kvGet con booleanos y objetos', () => {
  kvSet('flag-on', true)
  kvSet('flag-off', false)
  kvSet('payload', { nombre: 'oscar', items: [1, 2], activo: true })

  assert.equal(kvGet('flag-on'), true)
  assert.equal(kvGet('flag-off'), false)
  assert.deepEqual(kvGet('payload'), { nombre: 'oscar', items: [1, 2], activo: true })
  assert.equal(kvGet('no-existe'), null)
  assert.equal(kvGet('no-existe', 'fallback'), 'fallback')
})

test('member_stats + statsSnapshot', () => {
  const chat = '123@g.us'
  const jid = '573000000000@s.whatsapp.net'
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(chat, jid, 3, 2, 1, 'Alex', now)
  db.prepare('INSERT INTO command_stats (chat, name, count) VALUES (?, ?, ?)').run(chat, 'ss', 2)

  const snapshot = statsSnapshot(chat)
  assert.deepEqual(snapshot.totals, { messages: 3, commands: 2, stickers: 1, members: 1 })
  assert.deepEqual(snapshot.topCommands, [{ name: 'ss', count: 2 }])
  assert.equal(snapshot.topMembers.length, 1)
  assert.equal(snapshot.topMembers[0].jid, jid)
  assert.equal(snapshot.topMembers[0].nickname, 'Alex')

  assert.equal(statsSnapshot('otro@g.us').totals.members, 0)
})
