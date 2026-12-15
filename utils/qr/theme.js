import { INSTAGRAM_GRADIENT, PLATFORM_PALETTES, themeFor } from './constants.js'

const STYLE_ALIASES = new Map([
  ['classic', 'classic'],
  ['clasico', 'classic'],
  ['clásico', 'classic'],
  ['ig', 'ig'],
  ['insta', 'ig'],
  ['instagram', 'ig'],
  ['neon', 'neon'],
  ['neón', 'neon'],
  ['dark', 'neon'],
  ['laberinto', 'neon'],
  ['maze', 'neon'],
  ['circular', 'circular'],
  ['circle', 'circular'],
  ['liquid', 'liquid'],
  ['liquido', 'liquid'],
  ['líquido', 'liquid'],
  ['degradado', 'degradado'],
  ['gradiente', 'degradado'],
  ['gradient', 'degradado'],
  ['foto', 'foto'],
  ['photo', 'foto'],
  ['azul', 'azul'],
  ['blue', 'azul'],
  ['verde', 'verde'],
  ['green', 'verde'],
  ['badge', 'badge'],
  ['scanme', 'badge'],
  ['memphis', 'memphis'],
  ['arte', 'memphis'],
  ['3d', '3d'],
  ['relieve', '3d'],
  ['app', 'app'],
  ['invertido', 'app'],
  ['mosaic', 'mosaic'],
  ['pixel', 'mosaic'],
  ['hexagono', 'hexagono'],
  ['hexágono', 'hexagono'],
  ['hexagon', 'hexagono'],
  ['hex', 'hexagono'],
  ['visor', 'visor'],
  ['hud', 'visor'],
  ['scan', 'visor'],
  ['cyber', 'cyber'],
  ['cyberpunk', 'cyber'],
  ['glitch', 'cyber'],
  ['oro', 'oro'],
  ['gold', 'oro'],
  ['dorado', 'oro'],
  ['punteado', 'punteado'],
  ['dots', 'punteado'],
  ['puntos', 'punteado'],
  ['dot', 'punteado'],
  ['mancha', 'mancha'],
  ['blob', 'mancha'],
  ['ink', 'mancha'],
  ['tinta', 'mancha'],
  ['sombra', 'sombra'],
  ['shadow', 'sombra'],
  ['tech', 'tech'],
  ['tecnologia', 'tech'],
  ['tecnología', 'tech'],
  ['blueprint', 'tech'],
  ['bicolor', 'bicolor'],
  ['duo', 'bicolor'],
  ['dos-colores', 'bicolor'],
])
const PLATFORM_PATTERNS = [
  ['instagram', /(?:instagram\.com|instagr\.am)/i],
  ['youtube', /(?:youtube\.com|youtu\.be)/i],
  ['tiktok', /tiktok\.com/i],
  ['spotify', /(?:spotify\.com|spoti\.fi)/i],
  ['whatsapp', /(?:whatsapp\.com|wa\.me)/i],
]
export function detectPlatform(text = '') {
  const value = String(text || '')
  for (const [platform, pattern] of PLATFORM_PATTERNS) {
    if (pattern.test(value)) return platform
  }
  return null
}
function parseUrl(value) {
  const raw = String(value || '').trim()
  if (!raw || /\s/.test(raw)) return null

  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return new URL(raw)
    if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(raw)) return new URL(`https://${raw}`)
  } catch {
    return null
  }

  return null
}
export function titleFor(text = '', explicitTitle = null, platform = null) {
  if (explicitTitle) return explicitTitle

  const value = String(text || '').trim()
  if (!value) return 'ESCANÉAME'

  const url = parseUrl(value)
  if (url) {
    const handle = url.pathname.match(/@([\w.-]+)/)
    if (handle) return `@${handle[1]}`
    return url.hostname.replace(/^www\./i, '')
  }

  if (value.length <= 18) return value.toUpperCase()
  return 'ESCANÉAME'
}
function extractTitle(input) {
  const pattern = /--titulo(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/i
  const match = input.match(pattern)
  if (!match) return { text: input, title: null }

  const title = (match[1] ?? match[2] ?? match[3] ?? '').trim()
  const text = `${input.slice(0, match.index)} ${input.slice(match.index + match[0].length)}`
  return { text, title: title || null }
}
function tokenize(input) {
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g
  const tokens = []
  let match

  while ((match = pattern.exec(input))) {
    tokens.push(match[1] ?? match[2] ?? match[3])
  }

  return tokens
}
export function parseQrArgs(argsText = '') {
  const extracted = extractTitle(String(argsText || ''))
  const tokens = tokenize(extracted.text)
  const rest = []
  let style = null
  let sticker = false

  // Los flags con -- valen en cualquier posicion.
  for (const token of tokens) {
    const lower = token.toLowerCase()
    if (lower === '--sticker') {
      sticker = true
      continue
    }
    if (lower.startsWith('--')) {
      const alias = STYLE_ALIASES.get(lower.slice(2))
      if (alias) {
        style = alias
        continue
      }
    }
    rest.push(token)
  }

  // Las palabras sueltas solo cuentan al inicio o al final del mensaje.
  while (rest.length) {
    const lower = rest[0].toLowerCase()
    if (lower === 'sticker') {
      sticker = true
      rest.shift()
      continue
    }
    const alias = STYLE_ALIASES.get(lower)
    if (alias) {
      style = alias
      rest.shift()
      continue
    }
    break
  }

  while (rest.length) {
    const lower = rest[rest.length - 1].toLowerCase()
    if (lower === 'sticker') {
      sticker = true
      rest.pop()
      continue
    }
    const alias = STYLE_ALIASES.get(lower)
    if (alias) {
      style = alias
      rest.pop()
      continue
    }
    break
  }

  const text = rest.join(' ').trim()
  const platform = detectPlatform(text)

  return {
    text,
    style: style || 'classic',
    explicitStyle: Boolean(style),
    sticker,
    platform,
    title: titleFor(text, extracted.title, platform),
    explicitTitle: Boolean(extracted.title),
  }
}
export function paletteFor(style, { platform = null, explicitStyle = false } = {}) {
  if (style === 'ig') {
    if (!explicitStyle && platform && PLATFORM_PALETTES[platform]) return PLATFORM_PALETTES[platform]
    return INSTAGRAM_GRADIENT
  }
  return themeFor(style).code
}
