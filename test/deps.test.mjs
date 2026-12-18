import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDependencies, commandAvailable, dependencyChecks } from '../utils/deps.js'

const ok = () => ({ status: 0 })
const enoent = () => ({ status: null, error: Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }) })

test('commandAvailable: sin error cuenta como disponible', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: ok }), true)
})

test('commandAvailable: ENOENT cuenta como faltante', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: enoent }), false)
})

test('commandAvailable: un comando que sale con error sigue disponible', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: () => ({ status: 1 }) }), true)
})

test('commandAvailable: ETIMEDOUT cuenta como disponible', () => {
  const timeout = () => ({ error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) })
  assert.equal(commandAvailable('ffmpeg', { spawn: timeout }), true)
})

test('commandAvailable: si spawn lanza, es faltante', () => {
  const spawn = () => {
    throw new Error('boom')
  }
  assert.equal(commandAvailable('ffmpeg', { spawn }), false)
})

test('commandAvailable: comando vacio es faltante sin spawnear', () => {
  let called = false
  const spawn = () => {
    called = true
    return {}
  }
  assert.equal(commandAvailable('', { spawn }), false)
  assert.equal(called, false)
})

test('dependencyChecks: usa las rutas de config y omite python sin TTS', () => {
  const checks = dependencyChecks({
    ffmpegPath: 'C:/tools/ffmpeg.exe',
    ffprobePath: 'C:/tools/ffprobe.exe',
    ytDlpPath: 'C:/tools/yt-dlp.exe',
    tts: { enabled: false, pythonPath: 'C:/tools/python.exe' },
  })
  assert.deepEqual(
    checks.map((check) => check.name),
    ['ffmpeg', 'ffprobe', 'yt-dlp'],
  )
  assert.equal(checks[0].command, 'C:/tools/ffmpeg.exe')
})

test('dependencyChecks: incluye python con TTS activo', () => {
  const checks = dependencyChecks({
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    ytDlpPath: 'yt-dlp',
    tts: { enabled: true, pythonPath: 'py' },
  })
  const python = checks.find((check) => check.name === 'python')
  assert.equal(python.command, 'py')
})

test('checkDependencies: avisa solo los faltantes y los devuelve', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [
      { name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'los stickers de video' },
      { name: 'yt-dlp', command: 'yt-dlp', args: ['--version'], affects: 'las descargas' },
    ],
    probe: (cmd) => cmd === 'ffmpeg',
    log: (line) => logs.push(line),
  })
  assert.deepEqual(
    missing.map((check) => check.name),
    ['yt-dlp'],
  )
  assert.equal(logs.length, 1)
  assert.match(logs[0], /Falta yt-dlp en PATH/)
  assert.match(logs[0], /las descargas/)
})

test('checkDependencies: sin faltantes no imprime nada', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [{ name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'x' }],
    probe: () => true,
    log: (line) => logs.push(line),
  })
  assert.deepEqual(missing, [])
  assert.deepEqual(logs, [])
})

test('checkDependencies: si la sonda lanza, lo reporta faltante y sigue', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [
      { name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'x' },
      { name: 'yt-dlp', command: 'yt-dlp', args: ['--version'], affects: 'y' },
    ],
    probe: (cmd) => {
      if (cmd === 'ffmpeg') throw new Error('boom')
      return true
    },
    log: (line) => logs.push(line),
  })
  assert.deepEqual(
    missing.map((check) => check.name),
    ['ffmpeg'],
  )
  assert.equal(logs.length, 1)
})
