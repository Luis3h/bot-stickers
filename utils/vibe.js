import { hasInsultIntent } from './intent.js'

// Detección aislada de tono. No se inyecta automáticamente en el prompt de PixelBot.
const HISTORY_SCAN_LIMIT = 6

const SERIOUS_KEYWORDS = [
  'trabajar', 'trabajo', 'labor', 'policia', 'poli', 'dinero', 'plata', 'salario', 'sueldo',
  'factura', 'deuda', 'amor', 'relacion', 'matrimonio', 'mujer', 'marido', 'esposa', 'novia', 'novio',
  'familia', 'hermano', 'hermana', 'madre', 'padre', 'hospital', 'medicina', 'doctor', 'psicologo',
  'salud', 'emergencia', 'urgencia', 'robar', 'celular', 'telefono', 'examen', 'universidad', 'colegio',
  'profesor', 'maestro', 'impuestos', 'declarar', 'boda', 'divorcio', 'muerte', 'sepelio', 'duelo',
  'problemas', 'ayuda', 'urgente', 'legal', 'abogado', 'juez', 'tesorero', 'expulsar', 'renta', 'psicologia',
]

const JOKE_KEYWORDS = ['jaj', 'jej', 'jij', 'juju', 'meme', 'epic', 'bronca']

const VIBE_LINES = {
  serio:
    'La conversacion esta en modo SERIO: baja el chiste, responde claro, util y directo. Sin burlas, sin sarcasmo pesado y sin drama.',
  broma:
    'La conversacion esta en modo BROMA: sigue la vibra con ingenio, chispa y burlas amistosas. Se ligero y ocurrente, pero no fuerces la gracia ni te rias de cosas sensibles.',
  duro:
    'La conversacion esta en modo PICANTE: si te vacilan o tiran carrilla, responde con un comeback ingenioso y divertido. Nunca humilles, no uses insultos pesados ni ataques personales sensibles; mantenlo como vacile amistoso.',
}

function lower(text) {
  return String(text || '').toLowerCase()
}

function hasAnyKeyword(text, keywords) {
  const value = lower(text)
  return keywords.some((keyword) => value.includes(keyword))
}

function scanHistory(history) {
  const turns = Array.isArray(history) ? history : []
  const flags = { serious: false, joke: false, fight: false }

  for (let i = turns.length - 1; i >= 0 && turns.length - i <= HISTORY_SCAN_LIMIT; i -= 1) {
    const turn = turns[i]
    const content = typeof turn === 'string' ? turn : turn?.content || ''
    if (!content) continue
    if (hasInsultIntent(content)) flags.fight = true
    if (hasAnyKeyword(content, SERIOUS_KEYWORDS)) flags.serious = true
    if (hasAnyKeyword(content, JOKE_KEYWORDS)) flags.joke = true
  }

  return flags
}

export function detectVibe({ question, history } = {}) {
  const questionText = String(question || '')
  const current = {
    serious: hasAnyKeyword(questionText, SERIOUS_KEYWORDS),
    joke: hasAnyKeyword(questionText, JOKE_KEYWORDS),
    fight: hasInsultIntent(questionText),
  }
  const past = scanHistory(history)

  let label = null
  let intensity = 0
  let line = null

  const fight = current.fight || past.fight
  if (fight) {
    label = 'duro'
    intensity = 0.85
    line = VIBE_LINES.duro
  } else {
    const joke = current.joke || past.joke
    const serious = current.serious || past.serious
    if (joke) {
      label = 'broma'
      intensity = 0.6
      line = VIBE_LINES.broma
    } else if (serious) {
      label = 'serio'
      intensity = 0.7
      line = VIBE_LINES.serio
    }
  }

  return { label, intensity, line, signals: { current, past } }
}
