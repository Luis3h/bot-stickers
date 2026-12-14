import Database from 'better-sqlite3'
import config from '../config.js'
import { isBannedTic, stripBannedTics } from '../utils/tics.js'

const db = new Database(config.paths.db)

const banned = db
  .prepare("SELECT id, value FROM ai_memories WHERE type = 'expression'")
  .all()
  .filter((row) => isBannedTic(row.value))
const remove = db.prepare('DELETE FROM ai_memories WHERE id = ?')
for (const row of banned) remove.run(row.id)

const assistants = db.prepare("SELECT id, content FROM chat_history WHERE role = 'assistant'").all()
const update = db.prepare('UPDATE chat_history SET content = ? WHERE id = ?')
let changed = 0
for (const row of assistants) {
  const clean = stripBannedTics(row.content)
  if (clean !== row.content) {
    update.run(clean, row.id)
    changed += 1
  }
}

db.close()
console.log(`Expresiones prohibidas borradas: ${banned.length}${banned.length ? ` (${banned.map((b) => b.value).join(', ')})` : ''}`)
console.log(`Respuestas del historial limpiadas: ${changed}`)
