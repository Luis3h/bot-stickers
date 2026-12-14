import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

const file = path.join(config.paths.root, 'data', 'health.json')

let state = {
  startedAt: new Date().toISOString(),
  heartbeatAt: null,
  connected: false,
  connectedAt: null,
  disconnectedAt: new Date().toISOString(),
  lastMessageAt: null,
  pid: process.pid,
}

function write() {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}`
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
    fs.renameSync(tmp, file)
  } catch (error) {
    console.log(`[WARN] No pude escribir el latido: ${error.message}`)
  }
}

export function touchHealth(patch = {}) {
  state = {
    ...state,
    ...patch,
    heartbeatAt: new Date().toISOString(),
    pid: process.pid,
  }
  write()
  return { ...state }
}

export function setConnection(open) {
  const now = new Date().toISOString()
  return touchHealth({
    connected: Boolean(open),
    ...(open ? { connectedAt: now } : { disconnectedAt: now }),
  })
}

export function recordActivity() {
  return touchHealth({ lastMessageAt: new Date().toISOString() })
}

export function healthStatus() {
  let disk = null
  try {
    disk = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
  }
  const current = disk || state
  const ms = current.heartbeatAt ? Date.now() - Date.parse(current.heartbeatAt) : Infinity
  return {
    ...current,
    ageMs: Number.isFinite(ms) ? ms : null,
    stale: ms > (config.watchdog?.staleAfterMs || 120000),
  }
}

export function startHeartbeat() {
  touchHealth()
  const timer = setInterval(() => touchHealth(), config.watchdog?.heartbeatMs || 30000)
  timer.unref?.()
  return timer
}
