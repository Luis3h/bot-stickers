import { extractText, getQuotedMessage } from '../utils/media.js'

const MAX_CHARS = 500
const LANGUAGES = {
  es: 'Español',
  en: 'Inglés',
  pt: 'Portugués',
  fr: 'Francés',
  it: 'Italiano',
}

function unescapeHtml(text) {
  return String(text || '')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    ...options,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

// MyMemory no acepta "auto" como idioma de origen: detectamos el idioma con
// pistas sencillas y probamos pares explicitos antes de rendirnos.
function detectSource(text) {
  const value = ` ${String(text).toLowerCase()} `
  const scores = { es: 0, en: 0, pt: 0, fr: 0, it: 0 }
  const marks = [
    ['es', /\b(el|la|los|las|de|que|y|en|un|una|es|con|por|para|hola|mundo|buenos|d[ií]as|gracias|por favor|muy|m[aá]s)\b/gi],
    ['en', /\b(the|and|you|are|for|with|this|that|hello|world|good|thanks|please|is|it|to|of|in)\b/gi],
    ['pt', /\b(os|as|em|um|uma|ol[aá]|mundo|obrigad[oa]|n[aã]o|voc[eê]|est[aá]|por favor)\b/gi],
    ['fr', /\b(les|est|une|bonjour|monde|merci|oui|non|je|tu|avec|pour)\b/gi],
    ['it', /\b(gli|una|ciao|mondo|grazie|per favore|sono|con|per|che)\b/gi],
  ]

  for (const [lang, pattern] of marks) {
    scores[lang] = (value.match(pattern) || []).length
  }
  if (/[ñ¿¡]|(?<![a-z])[áéíóú](?![a-z])/i.test(value)) scores.es += 3
  if (/[ãõçâêô]/i.test(value)) scores.pt += 3
  if (/[èùœ]/i.test(value)) scores.fr += 2

  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]
  return best?.[1] ? best[0] : 'es'
}

async function myMemory(text, source, target) {
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(text) +
    '&langpair=' +
    encodeURIComponent(`${source}|${target}`)
  const data = await fetchJson(url)
  if (Number(data?.responseStatus) !== 200) return null
  const translated = data?.responseData?.translatedText
  return typeof translated === 'string' && translated.trim() ? translated : null
}

async function translate(text, target) {
  const detected = detectSource(text)
  const candidates = [...new Set(['auto', detected, 'es', 'en', 'pt', 'fr', 'it'])].slice(0, 5)

  for (const source of candidates) {
    if (source === target) continue
    try {
      const translated = await myMemory(text, source, target)
      if (translated) return unescapeHtml(translated)
    } catch (error) {
      console.log(`[WARN] MyMemory (${source}) falló: ${error.message}`)
    }
  }

  const data = await fetchJson('https://libretranslate.com/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: text, source: 'auto', target, format: 'text' }),
  })
  if (!data?.translatedText) throw new Error('LibreTranslate no devolvió texto')
  return unescapeHtml(data.translatedText)
}

export default {
  name: 'traducir',
  usage: '.traducir <idioma> <texto> (o responder a un mensaje con .traducir <idioma>)',
  description:
    'Traduce texto al idioma indicado (es, en, pt, fr, it) con MyMemory y respaldo LibreTranslate. ' +
    'Sin texto, traduce el mensaje citado. Detecta el idioma original automáticamente.',

  async run(ctx) {
    const input = String(ctx.argsText || '').trim()
    const match = input.match(/^([a-zA-Z]+)(?:\s+([\s\S]*))?$/)
    const target = LANGUAGES[String(match?.[1] || '').toLowerCase()] ? String(match[1]).toLowerCase() : null

    if (!target) {
      await ctx.reply('Idiomas válidos: es, en, pt, fr, it. Ejemplo: .traducir en hola mundo')
      return
    }

    let text = String(match?.[2] || '').trim()
    if (!text) {
      const quoted = getQuotedMessage(ctx.message)
      text = extractText(quoted?.message || null).trim()
    }
    if (!text) {
      await ctx.reply('Escribe el texto a traducir o responde a un mensaje con .traducir <idioma>.')
      return
    }
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS)

    try {
      const translated = await translate(text, target)
      await ctx.reply(`${LANGUAGES[target]}: ${translated}`)
    } catch (error) {
      console.log(`[ERROR] Fallo .traducir: ${error.message}`)
      await ctx.reply('No pude traducir ahora. Intenta de nuevo en unos minutos.')
    }
  },
}
