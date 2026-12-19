import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const watchdog = path.join(root, 'scripts', 'watchdog.mjs')

const fakeBotSource = `
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
fs.appendFileSync(path.join(dir, 'pids.txt'), process.pid + '\\n')
const health = path.join(dir, 'health.json')
const beat = () => fs.writeFileSync(health, JSON.stringify({
  heartbeatAt: new Date().toISOString(),
  connected: true,
  pid: process.pid,
}))
beat()
if (process.env.FAKE_HANG !== '1') setInterval(beat, 50)
setInterval(() => {}, 1000)
`

function makeTemp(prefix = 'watchdog-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function readPids(dir) {
  try {
    return fs
      .readFileSync(path.join(dir, 'pids.txt'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map(Number)
  } catch {
    return []
  }
}

async function waitFor(predicate, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timeout esperando: ${label}`)
}

function startWatchdog(dir, { hang = false } = {}) {
  const fakeBot = path.join(dir, 'fake-bot.mjs')
  fs.writeFileSync(fakeBot, fakeBotSource)
  return spawn(
    process.execPath,
    [
      watchdog,
      '--command', `node "${fakeBot}" "${dir}"`,
      '--health', path.join(dir, 'health.json'),
      '--log-dir', path.join(dir, 'logs'),
      '--stale-ms', '1200',
      '--check-ms', '300',
      '--backoff', '200,200',
      '--min-alive-ms', '0',
    ],
    {
      cwd: root,
      stdio: 'ignore',
      env: { ...process.env, FAKE_HANG: hang ? '1' : '0' },
    },
  )
}

function stopWatchdog(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(child.pid, 'SIGTERM')
    } catch {}
  }
}

function waitExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return Promise.race([
    new Promise((resolve) => child.once('exit', () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ])
}

// En Linux el supervisor tarda un instante en cerrar su bot y soltar los
// archivos: hay que esperar su salida antes de borrar el directorio.
async function stopWatchdogAndWait(child) {
  stopWatchdog(child)
  if (!child) return
  if (await waitExit(child, 5000)) return

  try {
    process.kill(child.pid, 'SIGKILL')
  } catch {}
  await waitExit(child, 2000)
}

function removeTemp(dir) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}

test('relanza el bot cuando lo matan a la fuerza', async (t) => {
  const dir = makeTemp()
  const child = startWatchdog(dir)
  t.after(async () => {
    await stopWatchdogAndWait(child)
    removeTemp(dir)
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque')
  process.kill(readPids(dir)[0], 'SIGKILL')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento tras la muerte')
  assert.ok(fs.readdirSync(path.join(dir, 'logs')).some((file) => /^bot-.*\.log$/.test(file)))
})

test('relanza el bot cuando deja de latir', async (t) => {
  const dir = makeTemp()
  const child = startWatchdog(dir, { hang: true })
  t.after(async () => {
    await stopWatchdogAndWait(child)
    removeTemp(dir)
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento por cuelgue', 20000)
})

test('funciona con rutas que tienen espacios', async (t) => {
  const base = makeTemp()
  const dir = path.join(base, 'con espacio')
  fs.mkdirSync(dir)
  const child = startWatchdog(dir)
  t.after(async () => {
    await stopWatchdogAndWait(child)
    removeTemp(base)
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque con espacios')
  process.kill(readPids(dir)[0], 'SIGKILL')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento con espacios')
})

test('un comando que falla al instante no se relanza en bucle sin espera', async (t) => {
  const dir = makeTemp()
  fs.writeFileSync(
    path.join(dir, 'crash-bot.mjs'),
    `import fs from 'node:fs'
import path from 'node:path'
fs.appendFileSync(path.join(process.argv[2], 'pids.txt'), process.pid + '\\n')
process.exit(1)
`,
  )
  const child = spawn(
    process.execPath,
    [
      watchdog,
      '--command', `node "${path.join(dir, 'crash-bot.mjs')}" "${dir}"`,
      '--health', path.join(dir, 'health.json'),
      '--log-dir', path.join(dir, 'logs'),
      '--stale-ms', '1200',
      '--check-ms', '300',
      '--backoff', '300,300',
      '--min-alive-ms', '0',
    ],
    { cwd: root, stdio: 'ignore' },
  )
  t.after(async () => {
    await stopWatchdogAndWait(child)
    removeTemp(dir)
  })

  await waitFor(() => readPids(dir).length >= 2, 'dos intentos')
  await new Promise((resolve) => setTimeout(resolve, 1000))
  const attempts = readPids(dir).length
  assert.ok(attempts <= 8, `demasiados relanzamientos seguidos: ${attempts}`)
})

function readLog(dir) {
  try {
    const logs = path.join(dir, 'logs')
    return fs
      .readdirSync(logs)
      .map((file) => fs.readFileSync(path.join(logs, file), 'utf8'))
      .join('\n')
  } catch {
    return ''
  }
}

test(
  'si el comando no puede arrancar, reintenta en vez de quedar sin supervisión',
  { skip: process.platform !== 'win32' && 'ComSpec inválido solo aplica en Windows' },
  async (t) => {
    const dir = makeTemp()
    const child = spawn(
      process.execPath,
      [
        watchdog,
        '--health', path.join(dir, 'health.json'),
        '--log-dir', path.join(dir, 'logs'),
        '--check-ms', '300',
        '--backoff', '200,200',
      ],
      {
        cwd: root,
        stdio: 'ignore',
        env: { ...process.env, ComSpec: path.join(dir, 'cmd-inexistente.exe') },
      },
    )
    t.after(async () => {
      await stopWatchdogAndWait(child)
      removeTemp(dir)
    })

    await waitFor(
      () => (readLog(dir).match(/reintento en/g) || []).length >= 1,
      'reintento tras fallo de arranque',
      10000,
    )
  },
)
