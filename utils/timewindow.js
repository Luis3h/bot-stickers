// Interpreta rangos de segundos escritos por el usuario, tanto en el comando
// (".ss 10 20", ".ss 10-20", ".ss 10") como en frases naturales que la IA o el
// enrutador de enlaces tienen que entender ("del segundo 10 al 20").
const NUMBER = String.raw`\d+(?:[.,]\d+)?`
const UNIT = String.raw`(?:segundos?|segs?|s)?`
// "10-20", "10:20", "10 a 20", "10 al 20", "10 hasta 20" o simplemente "10 20".
const SEPARATOR = String.raw`(?:\s*(?:-|–|—|:)\s*|\s+(?:a|al|hasta)\s+|\s+)`
// Marca de reloj m:ss o h:mm:ss y el separador entre dos de ellas.
const CLOCK = String.raw`\d{1,2}:\d{2}(?::\d{2})?`
const CLOCK_SEPARATOR = String.raw`(?:\s*(?:-|–|—|:)\s*|\s+(?:a|al|hasta)\s+|\s+)`

function secondsOf(value) {
  const number = Number(String(value).replace(',', '.'))
  return Number.isFinite(number) && number >= 0 ? number : null
}

function unitScale(unit) {
  return /^min/i.test(String(unit || '')) ? 60 : 1
}

function normalizeUnits(text) {
  return String(text)
    .replace(
      new RegExp(`\\b(minutos?|mins?)\\s+(${NUMBER})`, 'gi'),
      (_, __, value) => String(Math.round(secondsOf(value) * 60)),
    )
    .replace(
      new RegExp(`\\b(segundos?|segs?)\\s+(${NUMBER})`, 'gi'),
      (_, __, value) => String(secondsOf(value)),
    )
    .replace(
      new RegExp(`(${NUMBER})\\s*(minutos?|mins?)\\b`, 'gi'),
      (_, value) => String(Math.round(secondsOf(value) * 60)),
    )
    .replace(
      new RegExp(`(${NUMBER})\\s*(segundos?|segs?)\\b`, 'gi'),
      (_, value) => String(Math.round(secondsOf(value))),
    )
}

function stripUsed(text, used) {
  return String(text || '')
    .slice(used.length)
    .replace(/^[\s,;:.-]+/, '')
    .trim()
}

// Marca de tiempo tipo reloj: "1:59" (m:ss) o "1:02:03" (h:mm:ss). Se usa en
// lenguaje natural, donde un "1:59" es un instante y no un rango 1-59.
export function clockSeconds(raw) {
  const match = String(raw || '')
    .trim()
    .match(/^(?:(\d{1,2})\s*:\s*)?(\d{1,3})\s*:\s*(\d{2})$/)
  if (!match) return null

  const hours = match[1] != null ? Number(match[1]) : null
  const middle = Number(match[2])
  const tail = Number(match[3])
  if (tail >= 60) return null
  if (hours != null && middle >= 60) return null

  return hours != null ? hours * 3600 + middle * 60 + tail : middle * 60 + tail
}

// Convierte "1:59" dentro de una frase en "119 segundos" para que el resto del
// parser lo trate como un tiempo normal ("hasta el minuto 1:59" -> "hasta el 119").
function expandClocks(text) {
  return String(text).replace(
    /\b(?:(minutos?|mins?|horas?|hrs?)\s+)?(\d{1,3})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?\b/gi,
    (_, unit, first, second, third) => {
      const a = Number(first)
      const b = Number(second)
      if (third != null) return `${a * 3600 + b * 60 + Number(third)} segundos`
      if (/^h/i.test(unit || '')) return `${a * 3600 + b * 60} segundos`
      return `${a * 60 + b} segundos`
    },
  )
}

// Rango al principio del texto del comando: devuelve tambien el resto, que
// puede ser el nombre del sticker o un enlace.
export function parseLeadingWindow(raw) {
  const text = String(raw || '').trim()
  if (!text) return null

  // Dos marcas de reloj seguidas ("0:00 0:21", "1:59-2:30") son inicio y fin.
  // Sin esto, "0:00 0:21" se leia como el rango 0-0 y el 0:21 quedaba de nombre.
  const clocks = text.match(
    new RegExp(`^(${CLOCK})\\s*(?:${CLOCK_SEPARATOR})?(${CLOCK})(?=\\s|$)`, 'i'),
  )
  if (clocks) {
    const start = clockSeconds(clocks[1])
    const end = clockSeconds(clocks[2])
    if (start != null && end != null && end > start) {
      return { start, end, rest: stripUsed(text, clocks[0]) }
    }
  }

  const range = text.match(
    new RegExp(`^(${NUMBER})\\s*${UNIT}${SEPARATOR}(${NUMBER})\\s*${UNIT}(?=\\s|$)`, 'i'),
  )
  if (range) {
    const start = secondsOf(range[1])
    const end = secondsOf(range[2])
    if (start != null && end != null) {
      return { start, end, rest: stripUsed(text, range[0]) }
    }
  }

  const single = text.match(new RegExp(`^(${NUMBER})\\s*${UNIT}(?=\\s|$)`, 'i'))
  if (single) {
    const start = secondsOf(single[1])
    if (start != null) {
      return { start, end: null, rest: stripUsed(text, single[0]) }
    }
  }

  return null
}

// Frases naturales: "del segundo 10 al 20", "desde el minuto 1", "los primeros
// 15 segundos", "hasta el segundo 30". Devuelve null si no hay contexto de tiempo.
export function parseNaturalWindow(raw) {
  let text = String(raw || '').replace(/https?:\/\/\S+/gi, ' ')
  text = text.replace(/\s+/g, ' ').trim()
  if (!text) return null

  // "1:59" / "1:02:03" son marcas de tiempo, no rangos con dos puntos.
  text = expandClocks(text)

  // "los primeros 15 segundos" (si no dicen unidad, son segundos).
  const firsts = text.match(
    new RegExp(`\\bprimeros\\s+(${NUMBER})\\s*(segundos?|segs?|minutos?|mins?)?`, 'i'),
  )
  if (firsts) {
    const value = secondsOf(firsts[1])
    if (value != null) {
      return { start: 0, end: Math.round(value * unitScale(firsts[2])) }
    }
  }

  // "del minuto 1 al 2", "entre el segundo 10 y el 20".
  const pair = text.match(
    new RegExp(
      `\\b(?:del?|desde(?:\\s+el)?|entre(?:\\s+el)?)\\s+` +
        `(segundos?|segs?|minutos?|mins?)\\s+(${NUMBER})\\s*` +
        `(?:al|a|hasta(?:\\s+el)?|y|-)\\s*` +
        `(?:(segundos?|segs?|minutos?|mins?)\\s+)?(${NUMBER})`,
      'i',
    ),
  )
  if (pair) {
    const start = secondsOf(pair[2])
    const end = secondsOf(pair[4])
    // "del minuto 1 al 2": si el segundo numero no trae unidad, hereda la del primero.
    const endScale = pair[3] ? unitScale(pair[3]) : unitScale(pair[1])
    if (start != null && end != null) {
      return {
        start: Math.round(start * unitScale(pair[1])),
        end: Math.round(end * endScale),
      }
    }
  }

  const normalized = normalizeUnits(text)
  const numbers = [...normalized.matchAll(new RegExp(NUMBER, 'g'))]
    .map((match) => secondsOf(match[0]))
    .filter((value) => value != null)

  if (!numbers.length) return null

  // "desde el segundo 15 hasta el final" empieza en 15 y llega al final;
  // no es "hasta el segundo 15". El "hasta/al final" anula el fin.
  const untilEnd =
    /\b(?:hasta|al)\s+(?:el\s+)?(?:final|terminar|termina|acabar|acabe|que\s+termine|que\s+acabe)\b/i.test(
      text,
    )
  const hasTimeContext =
    /\b(segundos?|segs?|minutos?|mins?|primeros|desde|hasta|entre)\b/i.test(text) ||
    (untilEnd && /\b(?:desde|del)\b/i.test(text))
  const hasRange =
    new RegExp(`${NUMBER}\\s*(?:-|–|—|:)\\s*${NUMBER}`).test(normalized) ||
    new RegExp(`${NUMBER}\\s+(?:a|al|hasta)\\s+${NUMBER}`).test(normalized)

  if (!hasTimeContext && !hasRange) return null

  if (numbers.length === 1) {
    if (untilEnd) return { start: numbers[0], end: null }

    return /hasta/i.test(text)
      ? { start: 0, end: numbers[0] }
      : { start: numbers[0], end: null }
  }

  return { start: numbers[0], end: numbers[1] }
}
