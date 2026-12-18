import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clearOldLogs } from '../scripts/watchdog.mjs'

test('clearOldLogs borra los logs de más de 14 días y conserva el resto', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-logs-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))

  const oldLog = path.join(dir, 'bot-2026-01-01.log')
  const recentLog = path.join(dir, 'bot-2026-12-18.log')
  const other = path.join(dir, 'notas.txt')
  fs.writeFileSync(oldLog, 'viejo')
  fs.writeFileSync(recentLog, 'reciente')
  fs.writeFileSync(other, 'otro')
  const longAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000)
  fs.utimesSync(oldLog, longAgo, longAgo)

  assert.equal(clearOldLogs(dir), 1)
  assert.equal(fs.existsSync(oldLog), false)
  assert.equal(fs.existsSync(recentLog), true)
  assert.equal(fs.existsSync(other), true)
})
