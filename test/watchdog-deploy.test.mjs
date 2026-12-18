import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const require = createRequire(import.meta.url)

test('pm2 supervisa el watchdog', () => {
  const ecosystem = require('../ecosystem.config.cjs')
  const app = ecosystem.apps[0]
  assert.equal(app.script, 'scripts/watchdog.mjs')
  assert.equal(app.autorestart, true)
})

test('systemd reinicia siempre el watchdog', () => {
  const unit = fs.readFileSync(path.join(root, 'scripts', 'systemd', 'bot-stickers.service'), 'utf8')
  assert.match(unit, /^Restart=always$/m)
  assert.match(unit, /^ExecStart=.*watchdog\.mjs$/m)
})

test('watchdog.sh ejecuta el núcleo Node y es bash válido', (t) => {
  const script = path.join(root, 'scripts', 'watchdog.sh')
  const source = fs.readFileSync(script, 'utf8')
  assert.match(source, /watchdog\.mjs/)
  const bash = spawnSync('bash', ['--version'], { encoding: 'utf8' })
  if (bash.error || bash.status !== 0) return t.skip('bash no disponible en esta plataforma')
  const check = spawnSync('bash', ['-n', script], { encoding: 'utf8' })
  assert.equal(check.status, 0, check.stderr)
})

test('package.json expone el watchdog portable', () => {
  const pkg = require('../package.json')
  assert.equal(pkg.scripts['watchdog:portable'], 'node scripts/watchdog.mjs')
})
