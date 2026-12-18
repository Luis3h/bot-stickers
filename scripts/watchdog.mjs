import fs from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const DEFAULTS = {
  command: 'npm start',
  staleMs: 120000,
  checkMs: 30000,
  backoffs: [5000, 10000, 30000, 60000],
  minAliveMs: 60000,
}

function toNumber(value, flag) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`Valor inválido para ${flag}: ${value}`)
  }
  return number
}

// Opciones del watchdog. Las rutas relativas se resuelven contra la raíz del
// repo para que el script funcione igual desde cualquier cwd.
export function parseWatchdogArgs(argv, { root = ROOT } = {}) {
  const options = {
    command: DEFAULTS.command,
    healthFile: path.resolve(root, 'data', 'health.json'),
    logDir: path.resolve(root, 'logs'),
    staleMs: DEFAULTS.staleMs,
    checkMs: DEFAULTS.checkMs,
    backoffs: [...DEFAULTS.backoffs],
    minAliveMs: DEFAULTS.minAliveMs,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`Falta el valor de ${flag}`)
      index += 1
      return next
    }

    switch (flag) {
      case '--command':
        options.command = value()
        break
      case '--health':
        options.healthFile = path.resolve(root, value())
        break
      case '--log-dir':
        options.logDir = path.resolve(root, value())
        break
      case '--stale-ms':
        options.staleMs = toNumber(value(), flag)
        break
      case '--check-ms':
        options.checkMs = toNumber(value(), flag)
        break
      case '--backoff':
        options.backoffs = value().split(',').map((part) => toNumber(part, flag))
        break
      case '--min-alive-ms':
        options.minAliveMs = toNumber(value(), flag)
        break
      case '--help':
        options.help = true
        break
      default:
        throw new Error(`Opción desconocida: ${flag}`)
    }
  }

  return options
}

// Decide si el bot está colgado mirando data/health.json. Un archivo ausente o
// roto cuenta como cuelgue; un latido en el futuro (reloj desincronizado) no.
export function healthVerdict(health, { staleMs, now = Date.now() } = {}) {
  const heartbeat = health?.heartbeatAt ? Date.parse(health.heartbeatAt) : NaN
  if (!Number.isFinite(heartbeat)) {
    return { stale: true, reason: 'sin latido válido' }
  }

  const ageMs = now - heartbeat
  if (ageMs > staleMs) {
    return { stale: true, reason: `latido de hace ${Math.round(ageMs)} ms (umbral ${staleMs})` }
  }

  if (health.connected === false && health.disconnectedAt) {
    const downMs = now - Date.parse(health.disconnectedAt)
    if (Number.isFinite(downMs) && downMs > staleMs * 3) {
      return { stale: true, reason: `desconectado hace ${Math.round(downMs)} ms` }
    }
  }

  return { stale: false, reason: '' }
}

export function nextBackoff(backoffs, index) {
  const last = Math.max(0, backoffs.length - 1)
  const current = Math.min(Math.max(0, index), last)
  return { delayMs: backoffs[current], nextIndex: Math.min(current + 1, last) }
}

function today() {
  const now = new Date()
  const pad = (part) => String(part).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const LOG_RETENTION_MS = 14 * 24 * 60 * 60 * 1000
const LOG_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000

// Borra los logs de más de `maxAgeMs` (14 días por defecto), igual que hace el
// watchdog de PowerShell. Devuelve cuántos archivos eliminó.
export function clearOldLogs(logDir, { maxAgeMs = LOG_RETENTION_MS, now = Date.now() } = {}) {
  let removed = 0
  try {
    for (const entry of fs.readdirSync(logDir)) {
      if (!entry.endsWith('.log')) continue
      const file = path.join(logDir, entry)
      try {
        const stat = fs.statSync(file)
        if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
          fs.rmSync(file, { force: true })
          removed += 1
        }
      } catch {
      }
    }
  } catch {
    // Todavía no hay logs o el directorio no se puede leer: no es crítico.
  }
  return removed
}

function logLine(logDir, message) {
  const line = `${new Date().toISOString()} [WATCHDOG] ${message}`
  console.log(line)
  try {
    fs.mkdirSync(logDir, { recursive: true })
    fs.appendFileSync(path.join(logDir, `bot-${today()}.log`), `${line}\n`)
  } catch {
    // El log es informativo: si falla, el watchdog sigue.
  }
}

// Mata el proceso y todos sus descendientes: npm deja un node.exe hijo en
// Windows, y en POSIX el hijo corre en su propio grupo de procesos.
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    try {
      child.kill('SIGKILL')
    } catch {
    }
  }
}

// Supervisa options.command: lo relanza si muere (con backoff) o si el latido
// de data/health.json se cuelga. Funciona igual en Windows, Linux y Termux.
export function runWatchdog(options) {
  let child = null
  let backoffIndex = 0
  let startedAt = 0
  let restartTimer = null
  let nextCheck = 0
  let nextCleanup = 0
  let stopping = false

  const log = (message) => logLine(options.logDir, message)

  function scheduleRestart() {
    if (stopping || restartTimer) return
    const aliveMs = Date.now() - startedAt
    if (aliveMs >= options.minAliveMs) backoffIndex = 0
    const { delayMs, nextIndex } = nextBackoff(options.backoffs, backoffIndex)
    backoffIndex = nextIndex
    log(`reintento en ${delayMs} ms`)
    restartTimer = setTimeout(startChild, delayMs)
  }

  function startChild() {
    restartTimer = null
    if (stopping) return

    const logFile = path.join(options.logDir, `bot-${today()}.log`)
    fs.mkdirSync(options.logDir, { recursive: true })
    const fd = fs.openSync(logFile, 'a')

    log(`arrancando: ${options.command}`)
    const current = spawn(options.command, {
      cwd: ROOT,
      shell: true,
      stdio: ['ignore', fd, fd],
      detached: process.platform !== 'win32',
    })
    fs.closeSync(fd)
    child = current
    startedAt = Date.now()
    nextCheck = startedAt + options.checkMs

    current.on('exit', (code, signal) => {
      if (child !== current) return
      child = null
      if (stopping) return
      log(`proceso terminó (código=${code ?? signal})`)
      scheduleRestart()
    })

    current.on('error', (error) => {
      log(`no pude arrancar: ${error.message}`)
      // Si falló el spawn no hay proceso ni evento 'exit': hay que reprogramar
      // el intento o la supervisión queda muerta en silencio.
      if (current.pid === undefined && child === current) {
        child = null
        scheduleRestart()
      }
    })
  }

  function checkHealth() {
    if (Date.now() >= nextCleanup) {
      nextCleanup = Date.now() + LOG_CLEANUP_INTERVAL_MS
      clearOldLogs(options.logDir)
    }
    if (!child || Date.now() < nextCheck) return
    nextCheck = Date.now() + options.checkMs

    let health = null
    try {
      health = JSON.parse(fs.readFileSync(options.healthFile, 'utf8'))
    } catch {
    }

    const verdict = healthVerdict(health, { staleMs: options.staleMs })
    if (!verdict.stale) return

    log(`salud: ${verdict.reason}; matando y relanzando`)
    backoffIndex = 0
    killTree(child)
  }

  function stop() {
    if (stopping) return
    stopping = true
    clearInterval(checkTimer)
    if (restartTimer) clearTimeout(restartTimer)
    log('saliendo: matando al proceso hijo')
    killTree(child)
    process.exit(0)
  }

  if (options.help) {
    console.log('Uso: node scripts/watchdog.mjs [--command "npm start"] [--health ruta] [--log-dir ruta]')
    console.log('     [--stale-ms 120000] [--check-ms 30000] [--backoff 5000,10000,30000,60000] [--min-alive-ms 60000]')
    return
  }

  const checkTimer = setInterval(checkHealth, Math.max(50, Math.min(options.checkMs, 1000)))

  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  process.once('exit', () => killTree(child))

  startChild()
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (isMain) runWatchdog(parseWatchdogArgs(process.argv.slice(2)))
