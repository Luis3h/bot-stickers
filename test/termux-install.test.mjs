import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scriptPath = path.join(root, 'scripts', 'install-termux.sh')
const script = fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
const bash = spawnSync('bash', ['-c', 'true'], { stdio: 'ignore' })
const hasBash = !bash.error && bash.status === 0

test('install-termux.sh existe y es bash', () => {
  assert.equal(fs.existsSync(scriptPath), true)
  assert.match(script.split('\n')[0], /^#!.*bash/)
})

test('install-termux.sh instala dependencias, parchea Baileys y prepara .env', () => {
  assert.match(script, /pkg install/)
  assert.match(script, /npm install/)
  assert.match(script, /patch-baileys\.mjs/)
  assert.match(script, /\.env\.example/)
  assert.match(script, /process\.versions\.node/)
  assert.match(script, /20/)
})

test('install-termux.sh avisa si npm install falla', () => {
  assert.match(script, /npm install[\s\S]{0,300}build-essential/)
  assert.match(script, /npm install[\s\S]{0,300}exit 1/)
})

test(
  'install-termux.sh tiene sintaxis bash valida',
  { skip: hasBash ? false : 'bash no está disponible' },
  () => {
    const result = spawnSync('bash', ['-n', scriptPath], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  },
)
