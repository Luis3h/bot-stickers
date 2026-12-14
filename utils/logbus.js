import util from 'node:util'

const MAX_LINES = 500

const lines = []
const subscribers = new Set()
let installed = false

function toText(args) {
  try {
    return util.format(...args)
  } catch {
    try {
      return args.map((arg) => String(arg)).join(' ')
    } catch {
      return ''
    }
  }
}

export function subscribe(fn) {
  if (typeof fn !== 'function') return () => {}
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}

export function publish(level, line) {
  const entry = {
    level: String(level || 'log'),
    line: String(line ?? ''),
    time: new Date().toISOString(),
  }

  lines.push(entry)
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)

  for (const fn of [...subscribers]) {
    try {
      fn(entry)
    } catch {
      // Un suscriptor roto no debe detener el bus.
    }
  }

  return entry
}

export function getLines(n = 200) {
  const parsed = Number(n)
  const count = Number.isFinite(parsed) ? Math.max(0, Math.min(MAX_LINES, Math.floor(parsed))) : 200
  return lines.slice(-count).map((entry) => ({ ...entry }))
}

// Envuelve console.log/warn/error una sola vez. Se conserva el método anterior
// (por ejemplo el wrapper de readline de index.js) llamándolo con .apply(this, args).
export function installConsoleCapture() {
  if (installed) return false
  installed = true

  for (const level of ['log', 'warn', 'error']) {
    const original = console[level]
    if (typeof original !== 'function') continue

    console[level] = function capturedConsole(...args) {
      const text = toText(args)
      for (const piece of text.split(/\r?\n/)) publish(level, piece)
      return original.apply(this, args)
    }
  }

  return true
}
