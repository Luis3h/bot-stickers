import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
