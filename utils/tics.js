import config from '../config.js'

// Muletillas que el bot NO debe repetir en sus respuestas. Se pueden cambiar
// desde config.ai.bannedTics. Por defecto cubrimos "uuu" y "xd" con todas sus
// variantes ("uuuu", "xddd", etc.).
const DEFAULT_TICS = ['uu', 'xd']

function normalizeList() {
  const configured = config.ai?.bannedTics
  const source = Array.isArray(configured) && configured.length ? configured : DEFAULT_TICS
  return [...new Set(source.map((tic) => String(tic || '').trim().toLowerCase()).filter(Boolean))]
}

const BANNED = normalizeList()

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Cada letra puede venir repetida ("xddd", "uuu"), pero solo como palabra
// suelta: nunca dentro de una palabra real.
function flexible(tic) {
  return tic
    .split('')
    .map((letter) => `${escapeRegExp(letter)}+`)
    .join('')
}

const LEFT_BOUNDARY = '(^|[^a-z0-9áéíóúñü])'
const RIGHT_BOUNDARY = '(?=$|[^a-z0-9áéíóúñü])'

const LOOSE = BANNED.map((tic) => new RegExp(`${LEFT_BOUNDARY}${flexible(tic)}${RIGHT_BOUNDARY}`, 'gi'))
const EXACT = BANNED.map((tic) => new RegExp(`^${flexible(tic)}$`, 'i'))

export function bannedTics() {
  return [...BANNED]
}

export function isBannedTic(value) {
  const text = String(value || '').trim()
  if (!text) return false
  return EXACT.some((re) => re.test(text))
}

// Quita las muletillas de un texto final. Sirve tanto para limpiar respuestas
// del modelo como el historial que se le vuelve a mandar al prompt.
export function stripBannedTics(text) {
  let out = String(text ?? '')
  if (!out) return out

  let changed = true
  while (changed) {
    changed = false
    for (const re of LOOSE) {
      const next = out.replace(re, '$1')
      if (next !== out) {
        out = next
        changed = true
      }
    }
  }

  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^\s*[,.;:!?]+\s*/, '')
    .trim()
}
