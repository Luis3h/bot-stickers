import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import config from '../config.js'

const ROOT = config.paths.root
const BACKUPS = config.paths.backups
const NAME_RE = /^\d{4}-\d{2}-\d{2}_\d{4}$/

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}${pad(date.getMinutes())}`
  )
}

function log(...parts) {
  console.log('[BACKUP]', ...parts)
}

function label(source) {
  return path.relative(ROOT, source) || source
}

// Nunca copiar backups/ ni node_modules/, aunque aparezcan dentro de data/.
function dataFilter(source) {
  const absolute = path.resolve(source)
  const blocked = [
    path.resolve(ROOT, 'data', 'tmp'),
    path.resolve(ROOT, 'backups'),
    path.resolve(ROOT, 'node_modules'),
    path.resolve(BACKUPS),
  ]
  return !blocked.some((dir) => absolute === dir || absolute.startsWith(`${dir}${path.sep}`))
}

function copyIfPresent(source, destination, options = {}) {
  if (!fs.existsSync(source)) {
    log(`omitido (no existe): ${label(source)}`)
    return false
  }

  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.cpSync(source, destination, { recursive: fs.statSync(source).isDirectory(), force: true, ...options })
    log(`copiado: ${label(source)}`)
    return true
  } catch (error) {
    log(`ERROR copiando ${label(source)}: ${error.message}`)
    return false
  }
}

function prune(keep) {
  const limit = Math.max(1, Number(keep) || 7)
  fs.mkdirSync(BACKUPS, { recursive: true })

  const dirs = fs
    .readdirSync(BACKUPS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && NAME_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort()

  const removed = []
  for (const name of dirs.slice(0, Math.max(0, dirs.length - limit))) {
    try {
      fs.rmSync(path.join(BACKUPS, name), { recursive: true, force: true })
      removed.push(name)
      log(`borrado antiguo: ${name}`)
    } catch (error) {
      log(`ERROR borrando ${name}: ${error.message}`)
    }
  }

  return { kept: Math.min(limit, dirs.length), removed }
}

export async function runBackup() {
  fs.mkdirSync(BACKUPS, { recursive: true })
  const dir = path.join(BACKUPS, stamp())
  fs.mkdirSync(dir, { recursive: true })
  log(`inicio -> ${label(dir)}`)

  const copied = []
  for (const item of ['auth', 'data', 'config.js', '.env', 'qr.png']) {
    const options = item === 'data' ? { filter: dataFilter } : {}
    if (copyIfPresent(path.join(ROOT, item), path.join(dir, item), options)) copied.push(item)
  }

  const { kept, removed } = prune(config.database?.keepBackups ?? 7)
  const result = { dir, copied, kept, removed }
  log(`listo: ${copied.length} entradas, conservo ${kept}, borré ${removed.length}`)
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    log(`resultado: ${JSON.stringify(runBackup())}`)
  } catch (error) {
    log(`ERROR: ${error.stack || error.message}`)
    process.exitCode = 1
  }
}
