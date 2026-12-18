import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import config from '../config.js'

// Un archivo que no es SQLite no debe tumbar el bot ni dejar la base abierta a
// medias: el siguiente arranque tiene que poder reintentar y recuperarse.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-db-corrupt-test-'))
const dbFile = path.join(tmpDir, 'corrupt.sqlite')
config.paths.db = dbFile

const CORRUPT = 'esto no es una base de datos'

const { initDb, closeDb } = await import('../utils/db.js')

after(() => {
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

test('initDb con SQLite corrupto falla sin dejar la base abierta a medias', () => {
  fs.writeFileSync(dbFile, CORRUPT)

  assert.throws(() => initDb(dbFile), /not a database/i)

  // El archivo original no se borra ni se sobrescribe: es la única copia.
  assert.equal(fs.readFileSync(dbFile, 'utf8'), CORRUPT)

  // Un segundo intento vuelve a fallar por la base, no devuelve una conexión rota.
  assert.throws(() => initDb(dbFile), /not a database/i)
})

test('initDb se recupera cuando la base corrupta se reemplaza por una sana', () => {
  fs.rmSync(dbFile)

  // Sembramos la marca de migración para no leer los JSON reales de data/.
  const seed = new Database(dbFile)
  seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
  seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
  seed.close()

  const db = initDb(dbFile)
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kv'").get())
})
