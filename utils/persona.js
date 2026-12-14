// Modo camaleon: la personalidad sale del chat, no de un personaje fijo.
// Este modulo detecta la vibra, arma la linea de sistema y evita que el bot
// recicle saludos/frases prefabricadas de sus propias respuestas anteriores.

import { detectVibe } from './vibe.js'
import { stripBannedTics } from './tics.js'

const CANNED_PHRASE =
  '(qu[eé]\\s+(onda|tal|pasa|hubo|show|hay|cuentas)|todo\\s+bien|qu[eé]\\s+se\\s+arma(?:r?[aá])?|qu[eé]\\s+se\\s+arm[oó]|como\\s+vas|c[oó]mo\\s+vas)'

// Solo cuenta si la frase canned abre la respuesta; usada a media oracion
// puede ser natural ("jaja, que onda con eso").
const CANNED_REPLY_RE = new RegExp(`^[¡¿\\s]*${CANNED_PHRASE}`, 'i')

// Coincide con la frase canned completa, con nombre incluido y hasta el signo
// de cierre. Se usa para recortar la parte reciclada al inicio de una respuesta.
const LEADING_CANNED_RE = new RegExp(`^[¡¿\\s]*${CANNED_PHRASE}[^.!?\\n]*[.!?]?`, 'i')

const TRAILING_EMOJI_RE =
  /(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)+$/u

const SIMPLE_GREETING_RE =
  /^(hola+|hello|hi|hey|buenas|buenos dias|buen dia|buenas tardes|buenas noches|que onda|q onda|que tal|q tal|que hubo|q hubo|que mas|q mas|que show|que pasa|que hay|saludos|todo bien|como vas)(\s+(pixelbot|pixebot))?$/

export function stripSpeakerPrefix(text) {
  return String(text || '')
    .replace(/^\[[^\]]+\]:\s*/, '')
    .trim()
}

function plain(text) {
  return stripSpeakerPrefix(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function cleanText(text) {
  return String(text || '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:.\-–—]+/, '')
    .replace(/[\s,;:]+$/, '')
    .trim()
}

export function isSimpleGreeting(text) {
  const value = plain(text)
    .replace(/^[!?¡¿.,\s]+/, '')
    .replace(/[!?¡¿.,\s]+$/, '')
    .replace(/\s+/g, ' ')
  return SIMPLE_GREETING_RE.test(value)
}

export function isCannedReply(text) {
  const value = plain(text)
  if (!value) return false
  if (!CANNED_REPLY_RE.test(value)) return false

  const words = value.split(/\s+/).filter(Boolean).length
  // Una frase canned real o es cortisima ("¿qué tal?") o trae varias
  // clausulas ("¿qué onda, Alex? ¿qué se arma hoy?"). Asi no confundimos
  // una pregunta natural como "¿qué tal estuvo la reunion?".
  const inner = value.trim().slice(0, -1)
  const hasInternalBreak = /[.!?,;]/.test(inner)
  return words <= 4 || hasInternalBreak
}

export function stripCannedOpening(text) {
  let out = cleanText(text)
  for (let i = 0; i < 3; i += 1) {
    const next = cleanText(out.replace(LEADING_CANNED_RE, ' '))
    if (next === out) break
    out = next
  }
  return out
}

export function buildPersonaPrompt({ question = '', history = [], speaker = '' } = {}) {
  const vibe = detectVibe({ question, history }).label || 'neutro'
  const parts = [
    'Modo camaleon: tu tono, vocabulario y largo salen del chat de ahora, no de un personaje fijo. ' +
      'Copia el registro de los ultimos mensajes (slang, acentos, mayusculas, emojis, longitud, ritmo) sin exagerar ni caricaturizar.',
    'No abras con formulas de saludo ni frases de asistente. Varia como empiezas cada respuesta y no repitas la estructura de tus respuestas anteriores.',
    'Si el mensaje es corto, responde corto. No inventes contexto ni conversaciones que no aparecen en el historial.',
  ]

  if (speaker) parts.push(`Le respondes a ${speaker}, no al aire.`)

  if (vibe === 'broma') {
    parts.push('El chat viene de broma: sigue el juego con el mismo nivel, sin forzar chistes ni pasarte.')
  } else if (vibe === 'serio') {
    parts.push('El tema viene serio: baja el cotorreo y responde claro y util, sin sermones.')
  } else if (vibe === 'duro') {
    parts.push('Te estan picando: manten la calma, contesta con ingenio ligero y no entres al insulto ni al sarcasmo pesado.')
  }

  return parts.join(' ')
}

export function recentAssistantReplies(history = [], limit = 5) {
  return (Array.isArray(history) ? history : [])
    .filter((turn) => turn?.role === 'assistant')
    .map((turn) => String(turn.content || '').trim())
    .filter(Boolean)
    .slice(-limit)
}

function trailingEmojiTail(text) {
  return String(text || '').trim().match(TRAILING_EMOJI_RE)?.[0] || ''
}

// Corta la muletilla de cerrar todos los mensajes con el mismo combo de emojis:
// si el remate ya salio en una respuesta reciente, se quita (nunca deja vacio).
export function stripRepeatedEmojiTail(text, history = [], limit = 3) {
  const value = String(text || '').trim()
  if (!value) return value
  const tail = trailingEmojiTail(value)
  if (!tail) return value
  const recent = recentAssistantReplies(history, limit)
    .map((reply) => trailingEmojiTail(reply))
    .filter(Boolean)
  if (!recent.includes(tail)) return value
  return value.slice(0, -tail.length).trimEnd() || value
}

function openingKey(text) {
  return plain(text)
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 5)
    .join(' ')
}

function repeatsOpening(text, recentReplies) {
  const key = openingKey(text)
  if (!key) return false
  return recentReplies.some((reply) => openingKey(reply) === key)
}

function stripFirstClause(text) {
  const match = String(text || '').match(/[.!?\n]/)
  if (!match || match.index == null) return ''
  return cleanText(String(text).slice(match.index + 1))
}

function mirrorGreeting(question, recentReplies = []) {
  const value = plain(question)
  const raw = stripSpeakerPrefix(question)

  let base = 'hola'
  if (/buenos dias|buen dia/.test(value)) base = 'buenos días'
  else if (/buenas tardes/.test(value)) base = 'buenas tardes'
  else if (/buenas noches/.test(value)) base = 'buenas noches'
  else if (/que onda|q onda/.test(value)) base = 'qué onda'
  else if (/que tal|q tal/.test(value)) base = 'qué tal'
  else if (/que hubo|q hubo/.test(value)) base = 'qué hubo'
  else if (/que mas|q mas/.test(value)) base = 'qué más'
  else if (/todo bien/.test(value)) base = 'todo bien'
  else if (/hey|hi|hello/.test(value)) base = 'hey'
  else if (/buenas/.test(value)) base = 'buenas'

  const used = new Set(recentReplies.map((reply) => openingKey(reply)))
  const options = [base, 'hola', 'buenas', 'hey']
  const chosen = options.find((option) => !used.has(openingKey(option))) || base
  const wantsLowercase = /^[a-záéíóúñ]/.test(raw)

  return wantsLowercase ? chosen.toLowerCase() : chosen
}

// Aplica el filtro anti-cliche y anti-repeticion a la respuesta final.
export function finalizeReply(reply, { question = '', history = [], evil = false } = {}) {
  const original = String(reply || '').trim()
  if (!original) return original

  const recent = recentAssistantReplies(history)
  const greeting = isSimpleGreeting(question)
  let out = original

  if (isCannedReply(out)) {
    const stripped = stripCannedOpening(out)
    out = /[a-z0-9áéíóúñ]/i.test(stripped) ? stripped : ''
  }

  if (out && repeatsOpening(out, recent)) {
    const stripped = stripFirstClause(out)
    out = stripped.length >= 10 ? stripped : ''
  }

  if (!out) {
    // Con saludo, espejamos el registro del usuario. Sin saludo, conservamos
    // la respuesta original para no romper contestaciones con contexto.
    // En modo evil NUNCA se espeja un saludo formal: si queda vacio, el
    // llamador decide el remate.
    out = evil ? '' : (greeting ? mirrorGreeting(question, recent) : original)
  }

  if (evil && out && isSimpleGreeting(out)) out = ''

  // Ultima pasada: fuera muletillas prohibidas (uuu, xd y sus variantes) y
  // combos de emojis repetidos del mensaje anterior.
  // Si la respuesta era puro relleno, queda vacia para que el llamador decida.
  return stripRepeatedEmojiTail(cleanText(stripBannedTics(out)), history)
}
