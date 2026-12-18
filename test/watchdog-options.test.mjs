import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { healthVerdict, nextBackoff, parseWatchdogArgs } from '../scripts/watchdog.mjs'

test('parseWatchdogArgs: valores por defecto', () => {
  const options = parseWatchdogArgs([], { root: 'bot-root' })
  assert.equal(options.command, 'npm start')
  assert.equal(options.healthFile, path.resolve('bot-root', 'data', 'health.json'))
  assert.equal(options.logDir, path.resolve('bot-root', 'logs'))
  assert.equal(options.staleMs, 120000)
  assert.equal(options.checkMs, 30000)
  assert.deepEqual(options.backoffs, [5000, 10000, 30000, 60000])
  assert.equal(options.minAliveMs, 60000)
})

test('parseWatchdogArgs: acepta todas las opciones', () => {
  const options = parseWatchdogArgs(
    [
      '--command', 'node index.js',
      '--health', 'tmp/health.json',
      '--log-dir', 'tmp/logs',
      '--stale-ms', '500',
      '--check-ms', '100',
      '--backoff', '100,200,300',
      '--min-alive-ms', '0',
    ],
    { root: 'bot-root' },
  )
  assert.equal(options.command, 'node index.js')
  assert.equal(options.healthFile, path.resolve('bot-root', 'tmp/health.json'))
  assert.equal(options.logDir, path.resolve('bot-root', 'tmp/logs'))
  assert.equal(options.staleMs, 500)
  assert.equal(options.checkMs, 100)
  assert.deepEqual(options.backoffs, [100, 200, 300])
  assert.equal(options.minAliveMs, 0)
})

test('parseWatchdogArgs: rechaza opciones desconocidas y valores inválidos', () => {
  assert.throws(() => parseWatchdogArgs(['--nope']), /--nope/)
  assert.throws(() => parseWatchdogArgs(['--stale-ms', 'abc']), /--stale-ms/)
  assert.throws(() => parseWatchdogArgs(['--backoff', '100,abc']), /--backoff/)
})

test('healthVerdict: sin latido o JSON roto cuenta como cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  assert.equal(healthVerdict(null, { staleMs: 1000, now }).stale, true)
  assert.equal(healthVerdict({}, { staleMs: 1000, now }).stale, true)
  assert.equal(healthVerdict({ heartbeatAt: 'no-es-fecha' }, { staleMs: 1000, now }).stale, true)
})

test('healthVerdict: latido reciente o del futuro no es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const recent = { heartbeatAt: new Date(now - 500).toISOString() }
  const future = { heartbeatAt: new Date(now + 5000).toISOString() }
  assert.equal(healthVerdict(recent, { staleMs: 1000, now }).stale, false)
  assert.equal(healthVerdict(future, { staleMs: 1000, now }).stale, false)
})

test('healthVerdict: latido viejo es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const verdict = healthVerdict(
    { heartbeatAt: new Date(now - 1500).toISOString() },
    { staleMs: 1000, now },
  )
  assert.equal(verdict.stale, true)
  assert.match(verdict.reason, /latido/i)
})

test('healthVerdict: desconectado más de 3x el umbral es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const base = { heartbeatAt: new Date(now).toISOString(), connected: false }
  const short = { ...base, disconnectedAt: new Date(now - 2000).toISOString() }
  const long = { ...base, disconnectedAt: new Date(now - 3001).toISOString() }
  assert.equal(healthVerdict(short, { staleMs: 1000, now }).stale, false)
  assert.equal(healthVerdict(long, { staleMs: 1000, now }).stale, true)
})

test('nextBackoff: escala y se clampa en el último valor', () => {
  assert.deepEqual(nextBackoff([100, 200], 0), { delayMs: 100, nextIndex: 1 })
  assert.deepEqual(nextBackoff([100, 200], 1), { delayMs: 200, nextIndex: 1 })
  assert.deepEqual(nextBackoff([100, 200], 9), { delayMs: 200, nextIndex: 1 })
})
