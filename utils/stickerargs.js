import { clockSeconds, parseLeadingWindow, parseNaturalWindow } from './timewindow.js'

// "-c", "completo" o "entero" activan el modo de duracion completa en .ss.
// Tambien se aceptan en la herramienta ss de la IA, que arma el texto del comando.
const DURATION_FLAG = /(^|\s)-c(?=\s|$)/i
const DURATION_WORDS = /\b(?:completo|completa|entero|entera|todo\s+el\s+video)\b/i
const DURATION_PATTERNS = [
  /(^|\s)-c(?=\s|$)/gi,
  /\b(?:completo|completa|entero|entera|todo\s+el\s+video)\b/gi,
]

// ".s -n": convierte la imagen completa sin recortar la region detectada.
const NO_CROP_FLAG = /(^|\s)-n(?=\s|$)/i

export function parseNoCrop(raw) {
  return { noCrop: NO_CROP_FLAG.test(String(raw || '')) }
}

// Separa el tramo ("15 119", "10-20", "10") y el modo completo del texto de .ss.
// Las palabras de modo se quitan para que no terminen como nombre del sticker.
export function parseStickerArgs(raw) {
  const text = String(raw || '')
  const prioritizeDuration = DURATION_FLAG.test(text) || DURATION_WORDS.test(text)

  let withoutFlags = text
  for (const pattern of DURATION_PATTERNS) withoutFlags = withoutFlags.replace(pattern, ' ')
  withoutFlags = withoutFlags.replace(/\s+/g, ' ').trim()

  const window = parseLeadingWindow(withoutFlags)

  return {
    argsText: window ? window.rest : withoutFlags,
    prioritizeDuration,
    start: window ? window.start : null,
    end: window ? window.end : null,
  }
}

// Acepta numeros o textos como "10s", "1:20", "minuto 1" que a veces manda el modelo.
export function secondsArg(value, which = 'start') {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null

  const text = String(value).trim()
  if (!text) return null

  const direct = Number(text.replace(',', '.'))
  if (Number.isFinite(direct)) return direct

  const clock = clockSeconds(text)
  if (clock != null) return clock

  const natural = parseNaturalWindow(text)
  if (natural) {
    return which === 'end' ? natural.end ?? natural.start : natural.start
  }

  const leading = parseLeadingWindow(text)
  if (leading) {
    return which === 'end' ? leading.end ?? leading.start : leading.start
  }

  return null
}

// Convierte los parametros de la herramienta ss de la IA al texto que entiende .ss.
export function stickerToolArgs(argsObj = {}) {
  const parts = []
  const start = secondsArg(argsObj.inicio ?? argsObj.start ?? argsObj.desde, 'start')
  const end = secondsArg(argsObj.fin ?? argsObj.end ?? argsObj.hasta, 'end')
  const hasStart = Number.isFinite(start) && start > 0
  const hasEnd = Number.isFinite(end) && end > 0

  if (hasStart) parts.push(String(start))
  if (hasEnd) {
    if (!hasStart) parts.push('0')
    parts.push(String(end))
  }

  if (argsObj.priorizar_duracion || argsObj.priorizarDuracion || argsObj.completo) {
    parts.push('-c')
  }

  const link = String(argsObj.enlace || argsObj.link || argsObj.url || '').trim()
  if (link) parts.push(link)

  // Compatibilidad con el parametro generico "args": puede traer enlace o nombre.
  const extra = String(argsObj.args ?? argsObj.argsText ?? '').trim()
  if (extra) parts.push(extra)

  const name = String(argsObj.nombre || '').trim()
  if (name && name !== link && name !== extra) parts.push(name)

  return parts.join(' ')
}
