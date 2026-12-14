import QRCode from 'qrcode'
import sharp from 'sharp'

export const MAX_CHARS = 800
export const QR_SIZE = 900
export const CANVAS_SIZE = QR_SIZE
export const CARD_WIDTH = 680
export const CARD_HEIGHT = 740
export const CARD_X = (CANVAS_SIZE - CARD_WIDTH) / 2
export const CARD_Y = (CANVAS_SIZE - CARD_HEIGHT) / 2
export const CARD_RADIUS = 52
export const QR_AREA_SIZE = 520
export const QR_AREA_X = CARD_X + (CARD_WIDTH - QR_AREA_SIZE) / 2
export const QR_AREA_Y = CARD_Y + 60
// La norma pide 4 modulos, pero 2.5 conserva la lectura y gana area util.
export const QUIET_ZONE = 2.5
// El logo ocupa como maximo el 20% del area del QR.
export const LOGO_AREA_RATIO = 0.2
// Proporcion del contenedor que ocupa el bloque QR (incluida su quiet zone).
export const QR_BOX_RATIO = 0.9
// En el modo clasico la matriz apunta al 80% del lienzo para escaneo inmediato.
export const CLASSIC_MATRIX_RATIO = 0.8
// Los estilos de lienzo completo apuntan al 76% lineal: ~58% del area visible.
export const SCAN_MATRIX_RATIO = 0.76
// La matriz nunca baja del 55% del area del lienzo en los estilos de escaneo.
export const MIN_MATRIX_AREA_RATIO = 0.55
// Nivel Q: tolera el logo central y las formas decorativas sin perder lectura.
export const ERROR_CORRECTION_LEVEL = 'Q'
// Relleno de cada celda: entre 88% y 95% para maximizar el contraste.
export const MODULE_FILL_RATIO = 0.92
export const LIQUID_STROKE_RATIO = 0.9
export const LIQUID_DOT_RADIUS = 0.46

// Paleta del estilo clasico: lienzo blanco, marco grueso azul noche y fondo suave.
export const CLASSIC_CANVAS = '#FFFFFF'
export const CLASSIC_BACKGROUND = '#EBF0F5'
export const CLASSIC_INK = '#243442'
export const CLASSIC_FRAME_WIDTH = 16

export const INSTAGRAM_GRADIENT = ['#f09433', '#dc2743', '#bc1888']

const NEON_GRADIENT = ['#00f2fe', '#4facfe', '#00f5a0']
const BADGE_BACKGROUND = ['#1a237e', '#0d1352']
const BADGE_CODE = ['#1a237e', '#0072ff']
const BADGE_ACCENT = ['#00c6ff', '#0072ff']
const MEMPHIS_BACKGROUND = ['#fdf6e3', '#ffe8d6']
const MEMPHIS_CODE = ['#1a237e', '#ff6b6b']
const RELIEF_BACKGROUND = ['#e0e5ec', '#cfd8e3']
const RELIEF_CODE = ['#2d3748', '#4a5568']
const APP_BACKGROUND = ['#eef2ff', '#e0e7ff']
const APP_GRADIENT = ['#6a11cb', '#2575fc']
const MOSAIC_GRADIENT = ['#ff6b6b', '#4ecdc4']
const LIQUID_GRADIENT = ['#ff512f', '#dd2476']
const CIRCULAR_GRADIENT = ['#ff7a18', '#dc2743', '#7b2ff7']
const DEGRADADO_GRADIENT = ['#ff6a00', '#ee0979', '#6a11cb']
const DEGRADADO_BACKGROUND = ['#1b1035', '#3a0d4e']
const AZUL_GRADIENT = ['#00c6ff', '#0072ff']
const VERDE_GRADIENT = ['#1DB954', '#0f9b0f']
const PHOTO_GRADIENT = ['#0b0b12', '#2b2b3a']
const PHOTO_CODE = ['#111827', '#374151']

const HEXAGONO_BACKGROUND = ['#FBF7EF', '#F3E3C3']
const HEXAGONO_CODE = ['#7C2D12', '#B45309']
const VISOR_BACKGROUND = ['#050B16', '#0B1F35']
const VISOR_CODE = ['#0B3A53', '#0E7490']
const VISOR_ACCENT = ['#22D3EE', '#0EA5E9']
const CYBER_BACKGROUND = ['#0B0714', '#1B0B2E']
const CYBER_CODE = ['#4C1D95', '#0E7490']
const CYBER_ACCENT = ['#F0ABFC', '#22D3EE']
const ORO_BACKGROUND = ['#FBF6EA', '#EFDDB5']
const ORO_GRADIENT = ['#8C6A1F', '#C9A227', '#F0D477']
const ORO_CODE = ['#6B4E16', '#B8860B']
const PUNTEADO_BACKGROUND = ['#FDF2F8', '#FCE7F3']
const PUNTEADO_CODE = ['#9D174D', '#DB2777']
const MANCHA_BACKGROUND = ['#F0FDFA', '#FEF3C7']
const MANCHA_CODE = ['#134E4A', '#0F766E']
const SOMBRA_BACKGROUND = ['#E2E8F0', '#CBD5E1']
const SOMBRA_CODE = ['#0F172A', '#334155']
const TECH_BACKGROUND = ['#0B2545', '#123B63']
const TECH_CODE = ['#0C4A6E', '#075985']
const TECH_ACCENT = ['#38BDF8', '#0EA5E9']
const BICOLOR_BACKGROUND = ['#CCFBF1', '#EDE9FE']
const BICOLOR_A = '#0F766E'
const BICOLOR_B = '#6D28D9'

export const PLATFORM_PALETTES = {
  instagram: INSTAGRAM_GRADIENT,
  youtube: ['#ff4d4d', '#c4302b', '#282828'],
  tiktok: ['#25f4ee', '#fe2c55', '#111111'],
  spotify: ['#1db954', '#0f3d24', '#191414'],
  whatsapp: ['#25d366', '#128c7e', '#075e54'],
}

const THEMES = {
  classic: {
    background: ['#ffffff', '#ffffff'],
    code: ['#000000', '#000000'],
    label: ['#000000', '#000000'],
    card: '#ffffff',
    finder: '#000000',
  },
  ig: {
    background: INSTAGRAM_GRADIENT,
    code: ['#DC2743', '#BC1888'],
    label: ['#3B0764', '#831843'],
    card: '#ffffff',
    finder: '#BC1888',
  },
  neon: {
    background: ['#05050a', '#0b0b18'],
    code: ['#0B3B36', '#0E7490'],
    label: NEON_GRADIENT,
    card: '#E8FFF9',
    finder: '#0B3B36',
  },
  liquid: {
    background: LIQUID_GRADIENT,
    code: ['#C2410C', '#BE123C'],
    label: ['#ffffff', '#FFE4E6'],
    card: '#fff7ed',
    finder: '#BE123C',
  },
  circular: {
    background: CIRCULAR_GRADIENT,
    code: ['#DC2743', '#7B2FF7'],
    label: ['#ffffff', '#FDE68A'],
    card: '#ffffff',
    finder: '#320b35',
  },
  degradado: {
    background: DEGRADADO_BACKGROUND,
    code: ['#C2410C', '#BE185D', '#6D28D9'],
    label: DEGRADADO_GRADIENT,
    card: '#ffffff',
    finder: '#BE185D',
  },
  foto: {
    background: PHOTO_GRADIENT,
    code: PHOTO_CODE,
    label: ['#ffffff', '#E5E7EB'],
    card: '#ffffff',
    finder: '#111827',
  },
  azul: {
    background: AZUL_GRADIENT,
    code: ['#0072ff', '#0052cc'],
    label: ['#ffffff', '#E0F2FE'],
    card: '#ffffff',
    finder: '#003b8e',
  },
  verde: {
    background: VERDE_GRADIENT,
    code: ['#0f9b0f', '#0a6b0a'],
    label: ['#ffffff', '#DCFCE7'],
    card: '#ffffff',
    finder: '#0a6b0a',
  },
  badge: {
    background: BADGE_BACKGROUND,
    code: BADGE_CODE,
    label: ['#ffffff', '#dbeafe'],
    card: '#ffffff',
    finder: '#1a237e',
  },
  memphis: {
    background: MEMPHIS_BACKGROUND,
    code: ['#1a237e', '#B91C1C'],
    label: MEMPHIS_CODE,
    card: '#ffffff',
    finder: '#1a237e',
  },
  '3d': {
    background: RELIEF_BACKGROUND,
    code: RELIEF_CODE,
    label: RELIEF_CODE,
    card: '#ffffff',
    finder: '#2d3748',
  },
  app: {
    background: APP_BACKGROUND,
    code: APP_GRADIENT,
    label: APP_GRADIENT,
    card: '#ffffff',
    finder: '#4C1D95',
  },
  mosaic: {
    background: MOSAIC_GRADIENT,
    code: ['#BE123C', '#0F766E'],
    label: ['#ffffff', '#FFE66D'],
    card: '#ffffff',
    finder: '#1a1a2e',
  },
  hexagono: {
    background: HEXAGONO_BACKGROUND,
    code: HEXAGONO_CODE,
    label: ['#7C2D12', '#B45309'],
    card: '#FFFDF7',
    finder: '#7C2D12',
  },
  visor: {
    background: VISOR_BACKGROUND,
    code: VISOR_CODE,
    label: VISOR_ACCENT,
    card: '#EAF6FF',
    finder: '#0B3A53',
  },
  cyber: {
    background: CYBER_BACKGROUND,
    code: CYBER_CODE,
    label: CYBER_ACCENT,
    card: '#F5F3FF',
    finder: '#1E1B4B',
  },
  oro: {
    background: ORO_BACKGROUND,
    code: ORO_CODE,
    label: ['#8C6A1F', '#D4AF37'],
    card: '#FFFDF6',
    finder: '#3B2A12',
  },
  punteado: {
    background: PUNTEADO_BACKGROUND,
    code: PUNTEADO_CODE,
    label: ['#9D174D', '#DB2777'],
    card: '#FFFFFF',
    finder: '#9D174D',
  },
  mancha: {
    background: MANCHA_BACKGROUND,
    code: MANCHA_CODE,
    label: ['#0F766E', '#14B8A6'],
    card: '#FFFFFF',
    finder: '#134E4A',
  },
  sombra: {
    background: SOMBRA_BACKGROUND,
    code: SOMBRA_CODE,
    label: ['#334155', '#0F172A'],
    card: '#FFFFFF',
    finder: '#0F172A',
  },
  tech: {
    background: TECH_BACKGROUND,
    code: TECH_CODE,
    label: TECH_ACCENT,
    card: '#F8FAFC',
    finder: '#0C4A6E',
  },
  bicolor: {
    background: BICOLOR_BACKGROUND,
    code: [BICOLOR_A, BICOLOR_B],
    label: [BICOLOR_A, BICOLOR_B],
    card: '#FFFFFF',
    finder: BICOLOR_A,
  },
}

// Estilos de lienzo completo: la matriz manda y las decoraciones viven en el margen.
export const FULL_BLEED_STYLES = new Set([
  'ig',
  'neon',
  'circular',
  'liquid',
  'degradado',
  'foto',
  'azul',
  'verde',
  'badge',
  'memphis',
  '3d',
  'app',
  'mosaic',
  'hexagono',
  'visor',
  'cyber',
  'oro',
  'punteado',
  'mancha',
  'sombra',
  'tech',
  'bicolor',
])

export function themeFor(style = 'classic') {
  return THEMES[style] || THEMES.classic
}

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

const FINDER = 7
const DEFAULT_BOX_SIZE = Math.round(CARD_WIDTH * QR_BOX_RATIO)
const CIRCULAR_BOX_SIZE = 350
const BOX_SIZES = {
  badge: 500,
  memphis: 490,
  app: 520,
  mosaic: DEFAULT_BOX_SIZE,
  neon: 600,
  '3d': 550,
  foto: DEFAULT_BOX_SIZE,
}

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

export function logoBoxSize(areaSize = QR_AREA_SIZE) {
  return Math.floor(Number(areaSize) * Math.sqrt(LOGO_AREA_RATIO))
}

export function createQrMatrix(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: ERROR_CORRECTION_LEVEL })
  return { size: qr.modules.size, data: qr.modules.data, version: qr.version }
}

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  }[char]))
}

function gradientStops(colors) {
  const list = colors && colors.length ? colors : ['#000000']
  return list
    .map((color, index) => {
      const offset = list.length === 1 ? 0 : Math.round((index / (list.length - 1)) * 100)
      return `<stop offset="${offset}%" stop-color="${color}"/>`
    })
    .join('')
}

function linearGradient(id, colors, { x1 = 0, y1 = 0, x2 = 0, y2 = 0 } = {}) {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${gradientStops(colors)}</linearGradient>`
}

function radialGradient(id, colors, { cx = 0, cy = 0, r = 1 } = {}) {
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${gradientStops(colors)}</radialGradient>`
}

function finderOrigins(size) {
  return [
    { x: 0, y: 0, id: 'tl' },
    { x: size - FINDER, y: 0, id: 'tr' },
    { x: 0, y: size - FINDER, id: 'bl' },
  ]
}

function finderCells(size) {
  const cells = new Set()
  for (const origin of finderOrigins(size)) {
    for (let dy = 0; dy < FINDER; dy += 1) {
      for (let dx = 0; dx < FINDER; dx += 1) {
        cells.add(`${origin.x + dx},${origin.y + dy}`)
      }
    }
  }
  return cells
}

function hashText(text) {
  let hash = 2166136261
  const value = String(text || '')
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function qrCenterFor(style) {
  if (style === 'classic' || FULL_BLEED_STYLES.has(style)) {
    return { x: CANVAS_SIZE / 2, y: CANVAS_SIZE / 2 }
  }
  return { x: QR_AREA_X + QR_AREA_SIZE / 2, y: QR_AREA_Y + QR_AREA_SIZE / 2 }
}

// Caja centrada que deja la matriz en SCAN_MATRIX_RATIO del lienzo, sea cual sea su version.
function scanBoxFor(matrixSize) {
  const target = CANVAS_SIZE * SCAN_MATRIX_RATIO
  const size = Math.min(
    CANVAS_SIZE - 12,
    Math.round((target * (matrixSize + QUIET_ZONE * 2)) / matrixSize),
  )
  return { size, x: (CANVAS_SIZE - size) / 2, y: (CANVAS_SIZE - size) / 2 }
}

function qrBoxFor(style, matrixSize = null) {
  let size

  if (style === 'classic') {
    const target = CANVAS_SIZE * CLASSIC_MATRIX_RATIO
    size = matrixSize
      ? Math.min(CANVAS_SIZE - 8, Math.round((target * (matrixSize + QUIET_ZONE * 2)) / matrixSize))
      : Math.round(CANVAS_SIZE * 0.9)
  } else if (FULL_BLEED_STYLES.has(style)) {
    size = scanBoxFor(matrixSize || 33).size
  } else {
    size = style === 'circular' ? CIRCULAR_BOX_SIZE : BOX_SIZES[style] || DEFAULT_BOX_SIZE
  }

  const center = qrCenterFor(style)
  return { size, x: center.x - size / 2, y: center.y - size / 2 }
}

export function qrBoxSizeFor(style = 'classic', text = null) {
  if ((style === 'classic' || FULL_BLEED_STYLES.has(style)) && text) {
    const { size } = createQrMatrix(text)
    return qrBoxFor(style, size).size
  }
  return qrBoxFor(style).size
}

// Area de la matriz (sin quiet zone) frente al area visible del lienzo.
export function matrixAreaRatio(style, text) {
  const { size } = createQrMatrix(text)
  const box = qrBoxFor(style, size)
  const span = (box.size * size) / (size + QUIET_ZONE * 2)
  return (span * span) / (CANVAS_SIZE * CANVAS_SIZE)
}

function moduleGeometry(size, box) {
  const across = size + QUIET_ZONE * 2
  const unit = box.size / across
  return {
    unit,
    originX: box.x + QUIET_ZONE * unit,
    originY: box.y + QUIET_ZONE * unit,
  }
}

function effectiveLogoSize(boxSize, matrixSpan) {
  const maxByCanvas = logoBoxSize(QR_AREA_SIZE)
  const maxByArea = logoBoxSize(matrixSpan)
  const maxByBalance = Math.round(boxSize * 0.42)
  return Math.min(maxByCanvas, maxByArea, maxByBalance)
}

function inCenterClear(x, y, size, unit, logoSize) {
  const half = (logoSize / 2 + unit * 1.2) / unit
  const center = size / 2
  return Math.abs(x + 0.5 - center) < half && Math.abs(y + 0.5 - center) < half
}

function resolveTitle(style, text, platform, title) {
  if (title) return title
  if (style === 'badge') return 'SCAN ME'
  if (style === 'memphis') return 'SCAN HERE'
  if (style === 'neon') return 'SCAN ME'
  if (style === 'app') return 'SCAN ME'
  if (style === '3d') return 'SCAN ME'
  return titleFor(text, null, platform)
}

function labelText(title) {
  const value = String(title || 'ESCANÉAME').toUpperCase().trim() || 'ESCANÉAME'
  return value.length > 28 ? `${value.slice(0, 27)}…` : value
}

function labelFontSize(value) {
  const length = value.length
  if (length <= 8) return 42
  if (length <= 12) return 36
  if (length <= 16) return 30
  if (length <= 21) return 26
  if (length <= 26) return 22
  return 20
}

function labelMarkup(value, {
  x = CANVAS_SIZE / 2,
  y = CARD_Y + CARD_HEIGHT - 58,
  fill = 'url(#labelGradient)',
  fontSize = null,
  letterSpacing = 5,
  weight = 800,
} = {}) {
  const text = labelText(value)
  const size = fontSize || labelFontSize(text)
  return `<text data-label="true" x="${x}" y="${y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="${weight}" font-size="${size}" letter-spacing="${letterSpacing}" fill="${fill}">${escapeXml(text)}</text>`
}

function platformIcon(platform, size, x, y) {
  const icons = {
    instagram: [
      '<rect x="16" y="16" width="68" height="68" rx="20" fill="none" stroke="#e4405f" stroke-width="7"/>',
      '<circle cx="50" cy="50" r="17" fill="none" stroke="#e4405f" stroke-width="7"/>',
      '<circle cx="72" cy="28" r="5" fill="#e4405f"/>',
    ].join(''),
    youtube: [
      '<rect x="8" y="24" width="84" height="52" rx="16" fill="#ff0033"/>',
      '<path d="M42 38 64 50 42 62Z" fill="#ffffff"/>',
    ].join(''),
    tiktok: [
      '<path d="M62 16c2 10 9 17 20 19v12c-8 0-15-3-20-7v25a20 20 0 1 1-20-20c2 0 4 0 6 1V58a8 8 0 1 0 6 8V16Z" fill="#111111"/>',
    ].join(''),
    spotify: [
      '<circle cx="50" cy="50" r="36" fill="#1db954"/>',
      '<path d="M30 38c14-4 28-2 40 4" stroke="#111111" stroke-width="7" fill="none" stroke-linecap="round"/>',
      '<path d="M33 50c11-3 22-1 32 4" stroke="#111111" stroke-width="6" fill="none" stroke-linecap="round"/>',
      '<path d="M36 61c9-2 17-1 25 3" stroke="#111111" stroke-width="5" fill="none" stroke-linecap="round"/>',
    ].join(''),
    whatsapp: [
      '<path d="M50 10a38 38 0 0 0-33 57l-6 20 21-6a38 38 0 1 0 18-71Z" fill="#25d366"/>',
      '<path d="M37 30c-2 0-4 2-4 5 0 12 15 27 27 27 3 0 5-2 5-4l-1-6-7-3-4 4c-6-3-11-8-14-14l4-4-3-7Z" fill="#ffffff"/>',
    ].join(''),
  }

  const body = icons[platform]
  if (!body) return ''

  return `<g data-platform="${platform}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(size / 100).toFixed(4)})">${body}</g>`
}

function logoMarkup({ cx, cy, size, logoDataUri, platform, gradientId }) {
  const radius = size / 2
  const innerRadius = radius - Math.max(4, size * 0.035)
  const iconSize = size * 0.52
  const stroke = gradientId ? `url(#${gradientId})` : '#111111'
  const parts = []

  parts.push(
    `<circle cx="${cx}" cy="${cy}" r="${radius.toFixed(2)}" fill="#ffffff" stroke="${stroke}" stroke-opacity="0.85" stroke-width="${Math.max(2, size * 0.018).toFixed(2)}"/>`,
  )

  if (logoDataUri) {
    parts.push(
      `<clipPath id="logoClip"><circle cx="${cx}" cy="${cy}" r="${innerRadius.toFixed(2)}"/></clipPath>`,
      `<g clip-path="url(#logoClip)"><image x="${(cx - innerRadius).toFixed(2)}" y="${(cy - innerRadius).toFixed(2)}" width="${(innerRadius * 2).toFixed(2)}" height="${(innerRadius * 2).toFixed(2)}" preserveAspectRatio="xMidYMid slice" href="${logoDataUri}" xlink:href="${logoDataUri}"/></g>`,
    )
  } else if (platform) {
    parts.push(platformIcon(platform, iconSize, cx - iconSize / 2, cy - iconSize / 2))
  }

  return parts.join('')
}

function finderMarkup(origin, { unit, originX, originY, color, rxOuter = 18, rxInner = 10 }) {
  const x = originX + origin.x * unit
  const y = originY + origin.y * unit
  const outer = FINDER * unit

  return [
    `<rect data-finder="${origin.id}" x="${(x + unit / 2).toFixed(2)}" y="${(y + unit / 2).toFixed(2)}" width="${(outer - unit).toFixed(2)}" height="${(outer - unit).toFixed(2)}" rx="${rxOuter}" fill="none" stroke="${color}" stroke-width="${unit.toFixed(2)}"/>`,
    `<rect x="${(x + unit * 2).toFixed(2)}" y="${(y + unit * 2).toFixed(2)}" width="${(unit * 3).toFixed(2)}" height="${(unit * 3).toFixed(2)}" rx="${rxInner}" fill="${color}"/>`,
  ].join('')
}

function circularFinderMarkup(origin, { unit, originX, originY, color }) {
  const cx = originX + (origin.x + 3.5) * unit
  const cy = originY + (origin.y + 3.5) * unit

  return [
    `<g data-finder="${origin.id}">`,
    `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(unit * 3).toFixed(2)}" fill="none" stroke="${color}" stroke-width="${unit.toFixed(2)}"/>`,
    `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(unit * 1.5).toFixed(2)}" fill="${color}"/>`,
    '</g>',
  ].join('')
}

function liquidModules(ctx, { color = 'url(#qrGradient)', strokeScale = LIQUID_STROKE_RATIO, dotScale = LIQUID_DOT_RADIUS } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const lines = []
  const dots = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue

      const cx = originX + x * unit + unit / 2
      const cy = originY + y * unit + unit / 2
      const right = x + 1 < size && isVisible(x + 1, y)
      const down = y + 1 < size && isVisible(x, y + 1)
      dots.push(`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(unit * dotScale).toFixed(2)}"/>`)

      // Un solo trazo en L con unión redonda suaviza la esquina interior.
      if (right && down) {
        lines.push(`M${(cx + unit).toFixed(2)} ${cy.toFixed(2)}H${cx.toFixed(2)}V${(cy + unit).toFixed(2)}`)
      } else {
        if (right) lines.push(`M${cx.toFixed(2)} ${cy.toFixed(2)}H${(cx + unit).toFixed(2)}`)
        if (down) lines.push(`M${cx.toFixed(2)} ${cy.toFixed(2)}V${(cy + unit).toFixed(2)}`)
      }
    }
  }

  return [
    `<path d="${lines.join('')}" fill="none" stroke="${color}" stroke-width="${(unit * strokeScale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<g fill="${color}">${dots.join('')}</g>`,
  ].join('')
}

function dotModules(ctx, { color = 'url(#qrGradient)', radius = 0.46 } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const cx = originX + x * unit + unit / 2
      const cy = originY + y * unit + unit / 2
      modules.push(`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(unit * radius).toFixed(2)}"/>`)
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function roundedModules(ctx, { color = 'url(#qrGradient)', radius = 0.32 } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const modules = []
  const side = unit * MODULE_FILL_RATIO
  const inset = (unit - side) / 2

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const mx = originX + x * unit
      const my = originY + y * unit
      modules.push(
        `<rect x="${(mx + inset).toFixed(2)}" y="${(my + inset).toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" rx="${(unit * radius).toFixed(2)}"/>`,
      )
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function mosaicModules(ctx, { color = 'url(#qrGradient)' } = {}) {
  const { size, isVisible, originX, originY, unit, seed } = ctx
  const random = seededRandom(seed ^ 0x9e3779b9)
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const angle = (random() * 6 - 3).toFixed(2)
      if (!isVisible(x, y)) continue

      const side = unit * MODULE_FILL_RATIO
      const left = originX + x * unit + (unit - side) / 2
      const top = originY + y * unit + (unit - side) / 2
      const cx = left + side / 2
      const cy = top + side / 2
      modules.push(
        `<rect x="${left.toFixed(2)}" y="${top.toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" rx="${(unit * 0.1).toFixed(2)}" transform="rotate(${angle} ${cx.toFixed(2)} ${cy.toFixed(2)})"/>`,
      )
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function hexagonModules(ctx, { color = 'url(#qrGradient)' } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const radius = unit * 0.56
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const cx = originX + x * unit + unit / 2
      const cy = originY + y * unit + unit / 2
      const points = Array.from({ length: 6 }, (_, index) => {
        const angle = (Math.PI / 3) * index - Math.PI / 2
        return `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`
      }).join(' ')
      modules.push(`<polygon points="${points}"/>`)
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function visorModules(ctx, { color = 'url(#qrGradient)' } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const height = unit * 0.52
  const width = unit * 0.92
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const left = originX + x * unit + (unit - width) / 2
      const top = originY + y * unit + (unit - height) / 2
      modules.push(
        `<rect x="${left.toFixed(2)}" y="${top.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" rx="${(height / 2).toFixed(2)}"/>`,
      )
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function cyberModules(ctx, { color = 'url(#qrGradient)' } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const side = unit * 0.94
  const inset = (unit - side) / 2
  const cut = side * 0.3
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const left = originX + x * unit + inset
      const top = originY + y * unit + inset
      const d = [
        `M${(left + cut).toFixed(2)} ${top.toFixed(2)}`,
        `H${(left + side).toFixed(2)}`,
        `V${(top + side - cut).toFixed(2)}`,
        `L${(left + side - cut).toFixed(2)} ${(top + side).toFixed(2)}`,
        `H${left.toFixed(2)}`,
        `V${(top + cut).toFixed(2)}Z`,
      ].join('')
      modules.push(`<path d="${d}"/>`)
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function shadowModules(ctx, { color = 'url(#qrGradient)', shadow = '#64748B' } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const side = unit * MODULE_FILL_RATIO
  const inset = (unit - side) / 2
  const offset = unit * 0.14
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      modules.push(
        `<rect x="${(originX + x * unit + inset).toFixed(2)}" y="${(originY + y * unit + inset).toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" rx="${(unit * 0.22).toFixed(2)}"/>`,
      )
    }
  }

  return [
    `<g fill="${shadow}" opacity="0.5" transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)})">${modules.join('')}</g>`,
    `<g fill="${color}">${modules.join('')}</g>`,
  ].join('')
}

function techModules(ctx, { color = 'url(#qrGradient)' } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const side = unit * 0.86
  const inset = (unit - side) / 2
  const modules = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const left = originX + x * unit + inset
      const top = originY + y * unit + inset
      const cx = originX + x * unit + unit / 2
      const cy = originY + y * unit + unit / 2

      if (x + 1 < size && isVisible(x + 1, y)) {
        modules.push(`<rect x="${cx.toFixed(2)}" y="${(cy - unit * 0.08).toFixed(2)}" width="${(unit / 2).toFixed(2)}" height="${(unit * 0.16).toFixed(2)}"/>`)
      }
      if (y + 1 < size && isVisible(x, y + 1)) {
        modules.push(`<rect x="${(cx - unit * 0.08).toFixed(2)}" y="${cy.toFixed(2)}" width="${(unit * 0.16).toFixed(2)}" height="${(unit / 2).toFixed(2)}"/>`)
      }
      modules.push(
        `<rect x="${left.toFixed(2)}" y="${top.toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" rx="${(unit * 0.12).toFixed(2)}"/>`,
      )
    }
  }

  return `<g fill="${color}">${modules.join('')}</g>`
}

function bicolorModules(ctx, { colorA = BICOLOR_A, colorB = BICOLOR_B } = {}) {
  const { size, isVisible, originX, originY, unit } = ctx
  const side = unit * 0.94
  const inset = (unit - side) / 2
  const first = []
  const second = []

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isVisible(x, y)) continue
      const rect = `<rect x="${(originX + x * unit + inset).toFixed(2)}" y="${(originY + y * unit + inset).toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" rx="${(unit * 0.3).toFixed(2)}"/>`
      if (x + y <= size - 1) first.push(rect)
      else second.push(rect)
    }
  }

  return [
    `<g fill="${colorA}">${first.join('')}</g>`,
    `<g fill="${colorB}">${second.join('')}</g>`,
  ].join('')
}

function modulesMarkup(ctx, options = {}) {
  if (ctx.style === 'ig' || ctx.style === 'liquid' || ctx.style === 'neon') {
    return liquidModules(ctx, options)
  }
  if (ctx.style === 'mosaic') return mosaicModules(ctx, options)
  if (ctx.style === 'degradado') return roundedModules(ctx, { ...options, radius: 0.45 })
  if (ctx.style === 'foto') return dotModules(ctx, { ...options, radius: 0.47 })
  if (ctx.style === 'circular') return dotModules(ctx, options)
  if (ctx.style === 'hexagono') return hexagonModules(ctx, options)
  if (ctx.style === 'visor') return visorModules(ctx, options)
  if (ctx.style === 'cyber') return cyberModules(ctx, options)
  if (ctx.style === 'oro') return roundedModules(ctx, { ...options, radius: 0.28 })
  if (ctx.style === 'punteado') return dotModules(ctx, { ...options, radius: 0.46 })
  if (ctx.style === 'mancha') return liquidModules(ctx, { ...options, strokeScale: 0.94, dotScale: 0.5 })
  if (ctx.style === 'sombra' || ctx.style === '3d') return shadowModules(ctx, options)
  if (ctx.style === 'tech') return techModules(ctx, options)
  if (ctx.style === 'bicolor') return bicolorModules(ctx, options)
  return roundedModules(ctx, options)
}

function liquidFinderMarkup(origin, { unit, originX, originY, color }) {
  const x = originX + origin.x * unit
  const y = originY + origin.y * unit
  const outer = FINDER * unit
  const stroke = unit * 1.15

  return [
    `<g data-finder="${origin.id}" filter="url(#liquidGlow)">`,
    `<rect x="${(x + stroke / 2).toFixed(2)}" y="${(y + stroke / 2).toFixed(2)}" width="${(outer - stroke).toFixed(2)}" height="${(outer - stroke).toFixed(2)}" rx="${(unit * 2.2).toFixed(2)}" fill="none" stroke="${color}" stroke-width="${stroke.toFixed(2)}"/>`,
    `<circle cx="${(x + unit * 3.5).toFixed(2)}" cy="${(y + unit * 3.5).toFixed(2)}" r="${(unit * 1.55).toFixed(2)}" fill="${color}"/>`,
    '</g>',
  ].join('')
}

function doubleRingFinderMarkup(origin, { unit, originX, originY, color }) {
  const x = originX + origin.x * unit
  const y = originY + origin.y * unit

  return [
    `<g data-finder="${origin.id}">`,
    `<rect x="${(x + unit / 2).toFixed(2)}" y="${(y + unit / 2).toFixed(2)}" width="${(unit * 6).toFixed(2)}" height="${(unit * 6).toFixed(2)}" rx="${(unit * 2).toFixed(2)}" fill="none" stroke="${color}" stroke-width="${unit.toFixed(2)}"/>`,
    `<rect x="${(x + unit * 1.8).toFixed(2)}" y="${(y + unit * 1.8).toFixed(2)}" width="${(unit * 3.4).toFixed(2)}" height="${(unit * 3.4).toFixed(2)}" rx="${(unit * 1.1).toFixed(2)}" fill="none" stroke="${color}" stroke-width="${(unit * 0.55).toFixed(2)}"/>`,
    `<rect x="${(x + unit * 2.8).toFixed(2)}" y="${(y + unit * 2.8).toFixed(2)}" width="${(unit * 1.4).toFixed(2)}" height="${(unit * 1.4).toFixed(2)}" rx="${(unit * 0.45).toFixed(2)}" fill="${color}"/>`,
    '</g>',
  ].join('')
}

const SCAN_FINDER_RADII = {
  hexagono: 5,
  visor: 3,
  cyber: 2,
  oro: 8,
  punteado: 10,
  mancha: 20,
  sombra: 6,
  tech: 2,
  bicolor: 6,
}

// Los ojos de los estilos de lienzo completo conservan la estructura 7x7
// (anillo, separacion y centro 3x3) y solo cambian radios/acentos exteriores.
function scanFinderMarkup(origin, ctx) {
  const { unit, originX, originY } = ctx
  const x = originX + origin.x * unit
  const y = originY + origin.y * unit
  const rxOuter = Math.min(SCAN_FINDER_RADII[ctx.style] ?? 6, unit * 2.6)
  const color = ctx.style === 'bicolor' && origin.id !== 'tl' ? BICOLOR_B : ctx.theme.finder

  if (ctx.style === 'circular' || ctx.style === 'mosaic') {
    return circularFinderMarkup(origin, { unit, originX, originY, color })
  }

  if (ctx.style === 'liquid') {
    return liquidFinderMarkup(origin, { unit, originX, originY, color: 'url(#qrGradient)' })
  }

  if (ctx.style === 'degradado') {
    return doubleRingFinderMarkup(origin, { unit, originX, originY, color: 'url(#qrGradient)' })
  }

  const parts = [
    finderMarkup(origin, {
      unit,
      originX,
      originY,
      color,
      rxOuter,
      rxInner: Math.max(1.5, rxOuter * 0.55),
    }),
  ]

  if (ctx.style === 'visor' || ctx.style === 'tech' || ctx.style === 'neon') {
    const accent = ctx.style === 'visor'
      ? 'url(#visorAccent)'
      : ctx.style === 'neon'
        ? 'url(#neonFrameGradient)'
        : 'url(#techAccent)'
    const pad = unit * 0.75
    const length = unit * 1.8
    const width = Math.max(1.4, unit * 0.34)
    const paths = [
      `M${(x - pad).toFixed(2)} ${(y - pad + length).toFixed(2)}V${(y - pad).toFixed(2)}H${(x - pad + length).toFixed(2)}`,
      `M${(x + FINDER * unit + pad - length).toFixed(2)} ${(y - pad).toFixed(2)}H${(x + FINDER * unit + pad).toFixed(2)}V${(y - pad + length).toFixed(2)}`,
      `M${(x - pad).toFixed(2)} ${(y + FINDER * unit + pad - length).toFixed(2)}V${(y + FINDER * unit + pad).toFixed(2)}H${(x - pad + length).toFixed(2)}`,
      `M${(x + FINDER * unit + pad - length).toFixed(2)} ${(y + FINDER * unit + pad).toFixed(2)}H${(x + FINDER * unit + pad).toFixed(2)}V${(y + FINDER * unit + pad - length).toFixed(2)}`,
    ]
    parts.push(
      `<g data-finder-guard="${origin.id}" fill="none" stroke="${accent}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    )
  }

  if (ctx.style === 'oro') {
    parts.push(
      `<rect x="${(x - unit * 0.35).toFixed(2)}" y="${(y - unit * 0.35).toFixed(2)}" width="${(FINDER * unit + unit * 0.7).toFixed(2)}" height="${(FINDER * unit + unit * 0.7).toFixed(2)}" rx="${(unit * 1.4).toFixed(2)}" fill="none" stroke="url(#qrGradient)" stroke-width="${Math.max(1.2, unit * 0.18).toFixed(2)}"/>`,
    )
  }

  if (ctx.style === 'bicolor') {
    const accent = origin.id === 'tl' ? BICOLOR_B : BICOLOR_A
    parts.push(
      `<rect x="${(x - unit * 0.3).toFixed(2)}" y="${(y - unit * 0.3).toFixed(2)}" width="${(FINDER * unit + unit * 0.6).toFixed(2)}" height="${(FINDER * unit + unit * 0.6).toFixed(2)}" rx="${(unit * 1.2).toFixed(2)}" fill="none" stroke="${accent}" stroke-width="${Math.max(1.1, unit * 0.16).toFixed(2)}" opacity="0.8"/>`,
    )
  }

  return parts.join('')
}

function findersMarkup(ctx, { color = ctx.theme.finder, circular = false } = {}) {
  return finderOrigins(ctx.size)
    .map((origin) => {
      if (FULL_BLEED_STYLES.has(ctx.style)) return scanFinderMarkup(origin, ctx)
      if (circular) {
        return circularFinderMarkup(origin, {
          unit: ctx.unit,
          originX: ctx.originX,
          originY: ctx.originY,
          color,
        })
      }
      if (ctx.style === 'liquid') {
        return liquidFinderMarkup(origin, {
          unit: ctx.unit,
          originX: ctx.originX,
          originY: ctx.originY,
          color: 'url(#qrGradient)',
        })
      }
      if (ctx.style === 'degradado') {
        return doubleRingFinderMarkup(origin, {
          unit: ctx.unit,
          originX: ctx.originX,
          originY: ctx.originY,
          color: 'url(#qrGradient)',
        })
      }
      return finderMarkup(origin, {
        unit: ctx.unit,
        originX: ctx.originX,
        originY: ctx.originY,
        color,
      })
    })
    .join('')
}

function logoLayer(ctx, { gradientId = 'labelGradient' } = {}) {
  if (!ctx.hasLogo) return ''
  return logoMarkup({
    cx: ctx.centerX,
    cy: ctx.centerY,
    size: ctx.logoSize,
    logoDataUri: ctx.logoDataUri,
    platform: ctx.platform,
    gradientId,
  })
}

function circularDecorations(centerX, centerY, radius, squareHalf, seed) {
  const random = seededRandom(seed)
  const dots = []

  for (let attempt = 0; attempt < 900 && dots.length < 170; attempt += 1) {
    const angle = random() * Math.PI * 2
    const distance = Math.sqrt(random()) * (radius - 4)
    const x = centerX + Math.cos(angle) * distance
    const y = centerY + Math.sin(angle) * distance

    if (Math.abs(x - centerX) < squareHalf + 6 && Math.abs(y - centerY) < squareHalf + 6) continue

    const dotRadius = 1 + random() * 5
    const opacity = (0.2 + random() * 0.55).toFixed(2)
    dots.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dotRadius.toFixed(1)}" fill="url(#qrGradient)" opacity="${opacity}"/>`,
    )
  }

  return dots.join('')
}

// Panel claro que aísla la matriz del fondo decorativo.
function scanPanel(ctx) {
  const pad = ctx.unit * 1.5
  const span = ctx.size * ctx.unit
  return {
    x: ctx.originX - pad,
    y: ctx.originY - pad,
    width: span + pad * 2,
    height: span + pad * 2,
    radius: Math.max(14, ctx.unit * 1.3),
  }
}

// Rectángulo del lienzo con huecos en los tres ojos: las líneas láser pueden
// cruzar el diseño sin tocar nunca los patrones de búsqueda.
function finderSafePath(ctx, pad = 0.65) {
  const outer = `M0 0H${CANVAS_SIZE}V${CANVAS_SIZE}H0Z`
  const holes = finderOrigins(ctx.size).map((origin) => {
    const x = ctx.originX + (origin.x - pad) * ctx.unit
    const y = ctx.originY + (origin.y - pad) * ctx.unit
    const side = (FINDER + pad * 2) * ctx.unit
    return `M${x.toFixed(2)} ${y.toFixed(2)}H${(x + side).toFixed(2)}V${(y + side).toFixed(2)}H${x.toFixed(2)}Z`
  })
  return outer + holes.join('')
}

function scanDefs(ctx) {
  const { theme, box, style } = ctx
  const panel = scanPanel(ctx)
  const qrGradient = style === 'circular'
    ? radialGradient('qrGradient', theme.code, {
      cx: box.x + box.size / 2,
      cy: box.y + box.size / 2,
      r: box.size / 2,
    })
    : linearGradient('qrGradient', theme.code, {
      x1: box.x,
      y1: box.y,
      x2: box.x + box.size,
      y2: box.y + box.size,
    })
  const defs = [
    linearGradient('bgGradient', theme.background, {
      x1: 0,
      y1: 0,
      x2: CANVAS_SIZE,
      y2: CANVAS_SIZE,
    }),
    qrGradient,
    linearGradient('labelGradient', theme.label, {
      x1: 0,
      y1: 0,
      x2: CANVAS_SIZE,
      y2: 0,
    }),
    `<mask id="marginMask" maskUnits="userSpaceOnUse" x="0" y="0" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}"><rect width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" fill="#ffffff"/><rect x="${panel.x.toFixed(2)}" y="${panel.y.toFixed(2)}" width="${panel.width.toFixed(2)}" height="${panel.height.toFixed(2)}" rx="${panel.radius.toFixed(2)}" fill="#000000"/></mask>`,
    `<clipPath id="finderSafeClip" clipPathUnits="userSpaceOnUse"><path d="${finderSafePath(ctx)}" clip-rule="evenodd"/></clipPath>`,
  ]

  if (style === 'visor') {
    defs.push(
      linearGradient('visorAccent', VISOR_ACCENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
      '<filter id="visorGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
    )
  }

  if (style === 'tech') {
    defs.push(
      linearGradient('techAccent', TECH_ACCENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
    )
  }

  if (style === 'oro') {
    defs.push(
      linearGradient('oroFrame', ORO_GRADIENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
    )
  }

  if (style === 'bicolor') {
    defs.push(
      linearGradient('bicolorStroke', [BICOLOR_A, BICOLOR_B], { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
    )
  }

  if (style === 'sombra' || style === '3d') {
    defs.push(
      '<filter id="panelShadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="18" stdDeviation="18" flood-color="#0F172A" flood-opacity="0.3"/></filter>',
    )
  }

  if (style === 'cyber') {
    defs.push(
      '<filter id="cyberGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
    )
  }

  if (style === 'neon') {
    defs.push(
      linearGradient('neonFrameGradient', NEON_GRADIENT, { x1: 90, y1: 60, x2: 810, y2: 840 }),
      '<filter id="neonGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
    )
  }

  if (style === 'liquid') {
    defs.push(
      '<filter id="liquidGlow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
    )
  }

  if (style === 'degradado') {
    defs.push(
      linearGradient('degradadoBorder', DEGRADADO_GRADIENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
    )
  }

  if (style === 'badge') {
    defs.push(
      linearGradient('badgeAccent', BADGE_ACCENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
      '<filter id="badgeShadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000000" flood-opacity="0.3"/></filter>',
    )
  }

  if (style === 'app') {
    defs.push(
      linearGradient('appGradient', APP_GRADIENT, { x1: 0, y1: 0, x2: CANVAS_SIZE, y2: CANVAS_SIZE }),
      '<filter id="appShadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="22" stdDeviation="24" flood-color="#1e1b4b" flood-opacity="0.35"/></filter>',
    )
  }

  if (ctx.backgroundDataUri) {
    defs.push(
      '<filter id="photoBlur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>',
    )
  }

  return defs
}

function memphisBackground(seed) {
  const random = seededRandom(seed)
  const parts = []

  parts.push(`<path d="M0 130 C150 30 280 220 450 130 S740 20 900 140 V0 H0 Z" fill="#ffd166" opacity="0.9"/>`)
  parts.push(`<path d="M0 230 C180 130 300 310 480 220 S760 110 900 250" fill="none" stroke="#ff6b6b" stroke-width="26" stroke-linecap="round"/>`)
  parts.push(`<path d="M0 760 C160 680 280 840 460 760 S740 660 900 780 V900 H0 Z" fill="#ff6b6b" opacity="0.9"/>`)
  parts.push(`<path d="M0 690 C180 630 300 770 480 700 S760 610 900 710" fill="none" stroke="#1a237e" stroke-width="18" stroke-linecap="round"/>`)
  parts.push(`<circle cx="92" cy="336" r="58" fill="none" stroke="#1a237e" stroke-width="14"/>`)
  parts.push(`<circle cx="812" cy="386" r="78" fill="none" stroke="#ffd166" stroke-width="18"/>`)
  parts.push(`<circle cx="122" cy="724" r="46" fill="#ffd166"/>`)
  parts.push(`<circle cx="792" cy="716" r="54" fill="none" stroke="#1a237e" stroke-width="12"/>`)
  parts.push(`<path d="M760 190 q26 -34 52 0 q26 34 52 0" fill="none" stroke="#1a237e" stroke-width="8" stroke-linecap="round"/>`)

  for (let index = 0; index < 18; index += 1) {
    const x = (40 + random() * 820).toFixed(1)
    const y = (40 + random() * 820).toFixed(1)
    const radius = (3 + random() * 6).toFixed(1)
    const colors = ['#1a237e', '#ff6b6b', '#ffd166']
    const color = colors[Math.floor(random() * colors.length)]
    parts.push(`<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" opacity="0.7"/>`)
  }

  return parts.join('')
}

function focusBrackets({ x, y, size, length = 46, width = 10 }) {
  const right = x + size
  const bottom = y + size
  const paths = [
    `M${x} ${y + length} V${y} H${x + length}`,
    `M${right - length} ${y} H${right} V${y + length}`,
    `M${x} ${bottom - length} V${bottom} H${x + length}`,
    `M${right - length} ${bottom} H${right} V${bottom - length}`,
  ]

  return `<g data-focus="true" fill="none" stroke="url(#badgeAccent)" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`
}

function classicQrCard(ctx) {
  const parts = [
    `<rect width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" fill="${CLASSIC_CANVAS}"/>`,
    `<rect data-classic-frame="true" x="14" y="14" width="872" height="872" rx="8" fill="${CLASSIC_BACKGROUND}" stroke="${CLASSIC_INK}" stroke-width="${CLASSIC_FRAME_WIDTH}"/>`,
    `<rect x="38" y="38" width="824" height="824" rx="4" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.9"/>`,
  ]

  // Modulos conectados con uniones redondas: mismo trazo continuo, sin huecos.
  parts.push(liquidModules(ctx, { color: CLASSIC_INK, strokeScale: 0.92, dotScale: 0.46 }))
  for (const origin of finderOrigins(ctx.size)) {
    parts.push(
      finderMarkup(origin, {
        unit: ctx.unit,
        originX: ctx.originX,
        originY: ctx.originY,
        color: CLASSIC_INK,
        rxOuter: 6,
        rxInner: 3,
      }),
    )
  }
  parts.push(logoLayer(ctx, { gradientId: null }))

  return parts.join('')
}

function hexagonPoints(cx, cy, radius) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 3) * index - Math.PI / 2
    return `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`
  }).join(' ')
}

function scanLabel(ctx) {
  return labelMarkup(ctx.title, {
    y: CANVAS_SIZE - 16,
    fill: 'url(#labelGradient)',
    fontSize: 18,
    letterSpacing: 5,
    weight: 700,
  })
}

function panelMarkup(ctx, options = {}) {
  const {
    fill = ctx.theme.card,
    stroke = null,
    strokeWidth = 2,
    shadow = false,
  } = options
  const panel = scanPanel(ctx)

  return `<rect data-panel="true" x="${panel.x.toFixed(2)}" y="${panel.y.toFixed(2)}" width="${panel.width.toFixed(2)}" height="${panel.height.toFixed(2)}" rx="${panel.radius.toFixed(2)}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}"` : ''}${shadow ? ' filter="url(#panelShadow)"' : ''}/>`
}

// Lineas laser: siempre recortadas por finderSafeClip, aunque crucen la matriz.
function laserMarkup(ctx, {
  color = 'url(#visorAccent)',
  crossOpacity = 0.22,
  edgeOpacity = 0.85,
  diagonal = false,
} = {}) {
  const panel = scanPanel(ctx)
  const top = ctx.originY - ctx.unit * 1.05
  const bottom = ctx.originY + (ctx.size + 1.05) * ctx.unit
  const left = ctx.originX - ctx.unit * 1.05
  const right = ctx.originX + (ctx.size + 1.05) * ctx.unit
  const scanY = ctx.originY + ctx.size * ctx.unit * 0.62
  const lines = [
    `<line x1="${panel.x.toFixed(2)}" y1="${top.toFixed(2)}" x2="${(panel.x + panel.width).toFixed(2)}" y2="${top.toFixed(2)}" stroke-width="2.5" opacity="${edgeOpacity}"/>`,
    `<line x1="${panel.x.toFixed(2)}" y1="${bottom.toFixed(2)}" x2="${(panel.x + panel.width).toFixed(2)}" y2="${bottom.toFixed(2)}" stroke-width="2.5" opacity="${edgeOpacity}"/>`,
    `<line x1="${left.toFixed(2)}" y1="${panel.y.toFixed(2)}" x2="${left.toFixed(2)}" y2="${(panel.y + panel.height).toFixed(2)}" stroke-width="1.5" opacity="0.5"/>`,
    `<line x1="${right.toFixed(2)}" y1="${panel.y.toFixed(2)}" x2="${right.toFixed(2)}" y2="${(panel.y + panel.height).toFixed(2)}" stroke-width="1.5" opacity="0.5"/>`,
    `<line x1="${panel.x.toFixed(2)}" y1="${scanY.toFixed(2)}" x2="${(panel.x + panel.width).toFixed(2)}" y2="${scanY.toFixed(2)}" stroke-width="2" opacity="${crossOpacity}"/>`,
  ]

  if (diagonal) {
    lines.push(
      `<line x1="${panel.x.toFixed(2)}" y1="${panel.y.toFixed(2)}" x2="${(panel.x + panel.width).toFixed(2)}" y2="${(panel.y + panel.height).toFixed(2)}" stroke-width="2" opacity="0.18"/>`,
    )
  }

  return `<g data-laser="true" clip-path="url(#finderSafeClip)" stroke="${color}" stroke-linecap="round">${lines.join('')}</g>`
}

function scanCard(ctx, scene) {
  const parts = [
    `<g data-scan-style="${ctx.style}">`,
    `<rect width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" fill="url(#bgGradient)"/>`,
    `<g mask="url(#marginMask)">${scene.decor || ''}</g>`,
  ]

  if (scene.frame) parts.push(scene.frame)
  parts.push(panelMarkup(ctx, scene.panel))
  if (scene.laser) parts.push(scene.laser)
  parts.push(modulesMarkup(ctx))
  parts.push(findersMarkup(ctx))
  parts.push(logoLayer(ctx))
  parts.push(scanLabel(ctx))
  parts.push('</g>')

  return parts.join('')
}

function hexagonoScene(ctx) {
  const parts = [
    `<polygon points="${hexagonPoints(450, 450, 468)}" fill="none" stroke="#E7C98B" stroke-width="4" opacity="0.9"/>`,
    `<polygon points="${hexagonPoints(450, 450, 430)}" fill="none" stroke="#F3D9A4" stroke-width="14" opacity="0.7"/>`,
  ]

  for (let row = -1; row < 19; row += 1) {
    for (let col = -1; col < 19; col += 1) {
      const radius = 26
      const cx = col * radius * 1.74 + (row % 2 ? radius * 0.87 : 0)
      const cy = row * radius * 1.5
      if (cx < -40 || cx > 940 || cy < -40 || cy > 940) continue
      parts.push(`<polygon points="${hexagonPoints(cx, cy, radius - 2)}" fill="none" stroke="#D9B97A" stroke-width="1.6" opacity="0.5"/>`)
    }
  }

  return {
    decor: parts.join(''),
    panel: { stroke: '#B45309', strokeWidth: 3 },
  }
}

function visorScene(ctx) {
  const parts = []

  for (let index = 0; index <= 15; index += 1) {
    const position = index * 60
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#12395C" stroke-width="1" opacity="0.55"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#12395C" stroke-width="1" opacity="0.55"/>`)
  }

  parts.push(`<circle cx="450" cy="450" r="438" fill="none" stroke="#164B73" stroke-width="2" stroke-dasharray="5 16"/>`)

  const corners = [[30, 30, 1, 1], [870, 30, -1, 1], [30, 870, 1, -1], [870, 870, -1, -1]]
  for (const [x, y, sx, sy] of corners) {
    parts.push(`<path d="M${x} ${y + 96 * sy} V${y} H${x + 96 * sx}" fill="none" stroke="url(#visorAccent)" stroke-width="5" stroke-linecap="round"/>`)
  }

  for (let index = 0; index < 9; index += 1) {
    const x = 60 + index * 96
    parts.push(`<path d="M${x} 26h34" stroke="#22D3EE" stroke-width="3" opacity="0.5"/>`)
    parts.push(`<path d="M${x} 874h34" stroke="#22D3EE" stroke-width="3" opacity="0.5"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#visorAccent)', strokeWidth: 2.5 },
    laser: laserMarkup(ctx, { color: 'url(#visorAccent)' }),
  }
}

function cyberScene(ctx) {
  const random = seededRandom(ctx.seed)
  const parts = [
    `<path d="M36 36H318L360 78H864V864H582L540 822H36Z" fill="none" stroke="url(#labelGradient)" stroke-width="2.5" opacity="0.8"/>`,
    `<path d="M52 52H300L330 82" fill="none" stroke="#F0ABFC" stroke-width="6" opacity="0.6"/>`,
    `<path d="M848 848H600L570 818" fill="none" stroke="#22D3EE" stroke-width="6" opacity="0.6"/>`,
  ]

  for (let index = 0; index < 18; index += 1) {
    const x = 24 + random() * 852
    const y = 24 + random() * 852
    const width = 10 + random() * 64
    const height = 2 + random() * 4
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" fill="${index % 2 ? '#F0ABFC' : '#22D3EE'}" opacity="${(0.25 + random() * 0.5).toFixed(2)}"/>`)
  }

  parts.push(`<path d="M70 210H190V130H300" fill="none" stroke="#22D3EE" stroke-width="2" opacity="0.65"/>`)
  parts.push(`<circle cx="300" cy="130" r="5" fill="#22D3EE"/>`)
  parts.push(`<path d="M830 690H710V770H600" fill="none" stroke="#F0ABFC" stroke-width="2" opacity="0.65"/>`)
  parts.push(`<circle cx="600" cy="770" r="5" fill="#F0ABFC"/>`)

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 2 },
  }
}

function oroScene() {
  const parts = [
    `<rect x="18" y="18" width="864" height="864" rx="14" fill="none" stroke="url(#oroFrame)" stroke-width="8"/>`,
    `<rect x="34" y="34" width="832" height="832" rx="8" fill="none" stroke="url(#oroFrame)" stroke-width="2"/>`,
  ]

  const corners = [[52, 52, 1, 1], [848, 52, -1, 1], [52, 848, 1, -1], [848, 848, -1, -1]]
  for (const [x, y, sx, sy] of corners) {
    parts.push(`<path d="M${x} ${y + 70 * sy} V${y} H${x + 70 * sx}" fill="none" stroke="url(#oroFrame)" stroke-width="4" stroke-linecap="round"/>`)
    parts.push(`<path d="M${x + 18 * sx} ${y + 48 * sy} L${x + 48 * sx} ${y + 18 * sy}" stroke="url(#oroFrame)" stroke-width="2"/>`)
    parts.push(`<circle cx="${x + 26 * sx}" cy="${y + 26 * sy}" r="4" fill="#C9A227"/>`)
  }

  parts.push(
    `<path d="M450 20q30 34 0 68q-30 34 0 68" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M450 880q30-34 0-68q-30-34 0-68" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M20 450q34 30 68 0q34-30 68 0" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M880 450q-34 30-68 0q-34-30-68 0" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { fill: '#FFFDF6', stroke: 'url(#oroFrame)', strokeWidth: 2.5 },
  }
}

function punteadoScene(ctx) {
  const random = seededRandom(ctx.seed ^ 0x51ed270b)
  const parts = [
    `<circle cx="450" cy="450" r="438" fill="none" stroke="#F9A8D4" stroke-width="3" stroke-dasharray="2 16" stroke-linecap="round"/>`,
  ]

  for (let index = 0; index < 150; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const radius = 1 + random() * 6
    const colors = ['#F472B6', '#DB2777', '#FBCFE8', '#9D174D']
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}" fill="${colors[Math.floor(random() * colors.length)]}" opacity="${(0.25 + random() * 0.5).toFixed(2)}"/>`)
  }

  parts.push(
    `<circle cx="110" cy="450" r="80" fill="none" stroke="#DB2777" stroke-width="2" stroke-dasharray="3 10"/>`,
    `<circle cx="790" cy="450" r="80" fill="none" stroke="#DB2777" stroke-width="2" stroke-dasharray="3 10"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: '#F9A8D4', strokeWidth: 2.5 },
  }
}

function manchaScene(ctx) {
  const random = seededRandom(ctx.seed)
  const parts = [
    `<path d="M-80 170C100 40 250 260 430 140C610 20 760 220 980 100V-80H-80Z" fill="#99F6E4" opacity="0.75"/>`,
    `<path d="M-80 760C110 630 250 870 440 730C630 590 770 820 980 680V980H-80Z" fill="#FDE68A" opacity="0.85"/>`,
    `<circle cx="80" cy="450" r="170" fill="#FBCFE8" opacity="0.6"/>`,
    `<circle cx="840" cy="380" r="140" fill="#A7F3D0" opacity="0.65"/>`,
    `<circle cx="800" cy="760" r="90" fill="#FED7AA" opacity="0.6"/>`,
  ]

  for (let index = 0; index < 26; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const radius = 2 + random() * 8
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}" fill="#0F766E" opacity="${(0.12 + random() * 0.2).toFixed(2)}"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { fill: '#FFFFFF', stroke: '#99F6E4', strokeWidth: 3 },
  }
}

function sombraScene() {
  const blocks = [
    [40, 40, 190],
    [670, 40, 190],
    [40, 670, 190],
    [670, 670, 190],
    [300, 20, 300],
    [20, 330, 160],
    [720, 330, 160],
  ]
  const parts = ['<g opacity="0.5" fill="#94A3B8">']

  for (const [x, y, size] of blocks) {
    parts.push(`<rect x="${x + 14}" y="${y + 18}" width="${size}" height="${size}" rx="26"/>`)
  }

  parts.push('</g><g fill="#F1F5F9">')
  for (const [x, y, size] of blocks) {
    parts.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="26"/>`)
  }
  parts.push('</g>')

  for (let index = 0; index < 24; index += 1) {
    parts.push(`<path d="M${index * 50 - 200} 900L${index * 50 + 100} 0" stroke="#CBD5E1" stroke-width="2" opacity="0.6"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { shadow: true, stroke: '#CBD5E1', strokeWidth: 2 },
  }
}

function techScene() {
  const parts = []

  for (let index = 0; index <= 20; index += 1) {
    const position = index * 45
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#1E4E79" stroke-width="1" opacity="0.7"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#1E4E79" stroke-width="1" opacity="0.7"/>`)
  }

  for (const [x, y] of [[60, 60], [840, 60], [60, 840], [840, 840]]) {
    parts.push(`<circle cx="${x}" cy="${y}" r="26" fill="none" stroke="#38BDF8" stroke-width="2"/>`)
    parts.push(`<path d="M${x - 36} ${y}H${x + 36}M${x} ${y - 36}V${y + 36}" stroke="#38BDF8" stroke-width="2"/>`)
    parts.push(`<circle cx="${x}" cy="${y}" r="4" fill="#38BDF8"/>`)
  }

  for (let index = 0; index < 9; index += 1) {
    const x = 90 + index * 90
    parts.push(`<path d="M${x} 18v14M${x} 868v14" stroke="#7DD3FC" stroke-width="2" opacity="0.8"/>`)
  }

  parts.push(
    `<path d="M120 450H220M780 450H680" stroke="#38BDF8" stroke-width="2" stroke-dasharray="8 8" opacity="0.8"/>`,
    `<rect x="70" y="180" width="22" height="22" fill="none" stroke="#38BDF8" stroke-width="2"/>`,
    `<rect x="808" y="700" width="22" height="22" fill="none" stroke="#38BDF8" stroke-width="2"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: '#38BDF8', strokeWidth: 2 },
  }
}

function bicolorScene(ctx) {
  const parts = [
    `<path d="M0 0H${CANVAS_SIZE}L0 ${CANVAS_SIZE}Z" fill="${BICOLOR_A}" opacity="0.12"/>`,
    `<path d="M${CANVAS_SIZE} 0V${CANVAS_SIZE}H0Z" fill="${BICOLOR_B}" opacity="0.12"/>`,
  ]

  for (let index = 0; index < 12; index += 1) {
    const offset = index * 90 - 300
    parts.push(`<path d="M${offset} 900L${offset + 900} 0" stroke="${index % 2 ? BICOLOR_A : BICOLOR_B}" stroke-width="2" stroke-dasharray="8 14" opacity="0.35"/>`)
  }

  parts.push(
    `<circle cx="90" cy="90" r="54" fill="none" stroke="${BICOLOR_A}" stroke-width="8" opacity="0.5"/>`,
    `<circle cx="810" cy="810" r="54" fill="none" stroke="${BICOLOR_B}" stroke-width="8" opacity="0.5"/>`,
    `<circle cx="810" cy="90" r="24" fill="${BICOLOR_B}" opacity="0.4"/>`,
    `<circle cx="90" cy="810" r="24" fill="${BICOLOR_A}" opacity="0.4"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#bicolorStroke)', strokeWidth: 3 },
    laser: laserMarkup(ctx, { color: 'url(#bicolorStroke)', diagonal: true }),
  }
}

function igScene() {
  const parts = [
    `<circle cx="450" cy="450" r="446" fill="none" stroke="url(#labelGradient)" stroke-width="10" opacity="0.55"/>`,
    `<circle cx="450" cy="450" r="420" fill="none" stroke="#F09433" stroke-width="3" opacity="0.8"/>`,
    `<circle cx="450" cy="450" r="430" fill="none" stroke="#BC1888" stroke-width="4" stroke-dasharray="2 16" opacity="0.7"/>`,
    '<g fill="none" stroke="#DC2743" stroke-width="5" opacity="0.6">',
    '<rect x="38" y="38" width="120" height="120" rx="34"/><circle cx="98" cy="98" r="26"/>',
    '<rect x="742" y="38" width="120" height="120" rx="34"/><circle cx="802" cy="98" r="26"/>',
    '<rect x="38" y="742" width="120" height="120" rx="34"/><circle cx="98" cy="802" r="26"/>',
    '</g>',
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function neonScene() {
  const parts = [
    `<rect x="22" y="22" width="856" height="856" rx="34" fill="none" stroke="url(#neonFrameGradient)" stroke-width="6" filter="url(#neonGlow)"/>`,
    `<rect x="38" y="38" width="824" height="824" rx="26" fill="none" stroke="url(#neonFrameGradient)" stroke-width="2" opacity="0.8"/>`,
  ]

  for (let index = 0; index <= 14; index += 1) {
    const position = index * 64
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#0E7490" stroke-width="1" opacity="0.35"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#0E7490" stroke-width="1" opacity="0.35"/>`)
  }

  parts.push(
    `<path d="M60 210H180V120H300" fill="none" stroke="#22D3EE" stroke-width="2" opacity="0.7"/>`,
    `<circle cx="300" cy="120" r="5" fill="#22D3EE"/>`,
    `<path d="M840 690H720V780H600" fill="none" stroke="#00F5A0" stroke-width="2" opacity="0.7"/>`,
    `<circle cx="600" cy="780" r="5" fill="#00F5A0"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { fill: '#E8FFF9', stroke: 'url(#neonFrameGradient)', strokeWidth: 3 },
  }
}

function circularScene(ctx) {
  const parts = [
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.5"/>`,
    `<circle cx="450" cy="450" r="410" fill="none" stroke="#ffffff" stroke-width="8" stroke-dasharray="3 22" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="380" fill="none" stroke="#ffd166" stroke-width="3" opacity="0.7"/>`,
  ]

  for (let index = 0; index < 24; index += 1) {
    const angle = (Math.PI * 2 * index) / 24
    const inner = 414
    const outer = index % 2 ? 438 : 428
    parts.push(`<line x1="${(450 + Math.cos(angle) * inner).toFixed(1)}" y1="${(450 + Math.sin(angle) * inner).toFixed(1)}" x2="${(450 + Math.cos(angle) * outer).toFixed(1)}" y2="${(450 + Math.sin(angle) * outer).toFixed(1)}" stroke="#ffffff" stroke-width="3" opacity="0.55"/>`)
  }

  parts.push(circularDecorations(450, 450, 440, ctx.box.size / 2, ctx.seed))

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function liquidScene() {
  const parts = [
    `<path d="M-60 170C120 40 260 260 440 140C620 20 760 220 960 100V-60H-60Z" fill="#FF512F" opacity="0.8"/>`,
    `<path d="M-60 760C120 640 260 860 440 740C620 620 760 820 960 700V960H-60Z" fill="#DD2476" opacity="0.8"/>`,
    `<circle cx="90" cy="450" r="160" fill="#FFD166" opacity="0.7"/>`,
    `<circle cx="820" cy="380" r="130" fill="#FF512F" opacity="0.6"/>`,
    `<circle cx="820" cy="780" r="110" fill="#DD2476" opacity="0.6"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFF7ED" stroke-width="2" stroke-dasharray="8 12" opacity="0.7"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { fill: '#FFF7ED', stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function degradadoScene() {
  const parts = [
    `<rect x="22" y="22" width="856" height="856" rx="30" fill="none" stroke="url(#degradadoBorder)" stroke-width="4"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="url(#labelGradient)" stroke-width="10" opacity="0.4"/>`,
    `<circle cx="450" cy="450" r="410" fill="none" stroke="url(#labelGradient)" stroke-width="2" stroke-dasharray="10 12" opacity="0.7"/>`,
  ]

  for (let index = 0; index < 12; index += 1) {
    parts.push(`<line x1="${index * 90 - 100}" y1="900" x2="${index * 90 + 100}" y2="0" stroke="url(#labelGradient)" stroke-width="3" opacity="0.3"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#degradadoBorder)', strokeWidth: 3 },
  }
}

function fotoScene(ctx) {
  const parts = []

  if (ctx.backgroundDataUri) {
    parts.push(
      `<image x="0" y="0" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" preserveAspectRatio="xMidYMid slice" filter="url(#photoBlur)" href="${ctx.backgroundDataUri}" xlink:href="${ctx.backgroundDataUri}"/>`,
      `<rect width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" fill="#0B0B12" opacity="0.35"/>`,
    )
  }

  for (let index = 0; index < 10; index += 1) {
    parts.push(`<rect x="24" y="${40 + index * 84}" width="26" height="46" rx="6" fill="#F8FAFC" opacity="0.55"/>`)
    parts.push(`<rect x="850" y="${40 + index * 84}" width="26" height="46" rx="6" fill="#F8FAFC" opacity="0.55"/>`)
  }

  parts.push(`<path d="M50 110V50H110M790 50H850V110M50 790V850H110M850 790V850H790" fill="none" stroke="#F8FAFC" stroke-width="4" opacity="0.7"/>`)

  return {
    decor: parts.join(''),
    panel: { stroke: '#CBD5E1', strokeWidth: 3 },
  }
}

function azulScene() {
  const parts = [
    `<circle cx="450" cy="450" r="445" fill="none" stroke="#E0F2FE" stroke-width="3" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="415" fill="none" stroke="#BAE6FD" stroke-width="10" opacity="0.5"/>`,
    `<path d="M0 300Q150 220 300 300T600 300T900 300" fill="none" stroke="#E0F2FE" stroke-width="6" opacity="0.6"/>`,
    `<path d="M0 620Q150 540 300 620T600 620T900 620" fill="none" stroke="#E0F2FE" stroke-width="6" opacity="0.6"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function verdeScene() {
  const parts = [
    `<circle cx="450" cy="450" r="445" fill="none" stroke="#DCFCE7" stroke-width="3" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="415" fill="none" stroke="#BBF7D0" stroke-width="10" opacity="0.5"/>`,
    `<path d="M0 250Q150 330 300 250T600 250T900 250" fill="none" stroke="#DCFCE7" stroke-width="6" opacity="0.6"/>`,
    `<path d="M0 650Q150 730 300 650T600 650T900 650" fill="none" stroke="#DCFCE7" stroke-width="6" opacity="0.6"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function badgeScene(ctx) {
  const panel = scanPanel(ctx)
  const parts = [
    `<circle cx="450" cy="430" r="400" fill="#3949AB" opacity="0.35"/>`,
    `<circle cx="450" cy="430" r="330" fill="none" stroke="url(#badgeAccent)" stroke-width="2" stroke-dasharray="6 14" opacity="0.8"/>`,
    `<circle cx="120" cy="180" r="60" fill="#00C6FF" opacity="0.25"/>`,
    `<circle cx="790" cy="700" r="80" fill="#0072FF" opacity="0.25"/>`,
  ]
  const frame = focusBrackets({
    x: panel.x - 14,
    y: panel.y - 14,
    size: panel.width + 28,
    length: 64,
    width: 8,
  })

  return {
    decor: parts.join(''),
    frame,
    panel: { stroke: 'url(#badgeAccent)', strokeWidth: 3 },
  }
}

function memphisScene(ctx) {
  return {
    decor: memphisBackground(ctx.seed),
    panel: { stroke: '#1a237e', strokeWidth: 3 },
  }
}

function reliefScene() {
  const parts = [
    `<rect x="40" y="40" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="610" y="40" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="40" y="610" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="610" y="610" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { shadow: true, stroke: '#D7DEE8', strokeWidth: 2 },
  }
}

function appScene() {
  const parts = [
    `<rect x="32" y="32" width="180" height="180" rx="58" fill="url(#appGradient)" opacity="0.5"/>`,
    `<rect x="688" y="688" width="180" height="180" rx="58" fill="url(#appGradient)" opacity="0.5"/>`,
    `<circle cx="820" cy="120" r="70" fill="#6A11CB" opacity="0.25"/>`,
    `<circle cx="90" cy="780" r="90" fill="#2575FC" opacity="0.25"/>`,
    `<ellipse cx="450" cy="90" rx="220" ry="50" fill="#FFFFFF" opacity="0.45"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#appGradient)', strokeWidth: 3 },
  }
}

function mosaicScene(ctx) {
  const random = seededRandom(ctx.seed ^ 0x7f4a7c15)
  const colors = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#1A535C']
  const parts = [
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="12 10" opacity="0.8"/>`,
  ]

  for (let index = 0; index < 40; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const side = 10 + random() * 34
    const angle = (random() * 20 - 10).toFixed(1)
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${side.toFixed(1)}" height="${side.toFixed(1)}" rx="4" fill="${colors[Math.floor(random() * colors.length)]}" opacity="${(0.35 + random() * 0.4).toFixed(2)}" transform="rotate(${angle} ${(x + side / 2).toFixed(1)} ${(y + side / 2).toFixed(1)})"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function fullBleedCard(ctx) {
  const scenes = {
    ig: igScene,
    neon: neonScene,
    circular: circularScene,
    liquid: liquidScene,
    degradado: degradadoScene,
    foto: fotoScene,
    azul: azulScene,
    verde: verdeScene,
    badge: badgeScene,
    memphis: memphisScene,
    '3d': reliefScene,
    app: appScene,
    mosaic: mosaicScene,
    hexagono: hexagonoScene,
    visor: visorScene,
    cyber: cyberScene,
    oro: oroScene,
    punteado: punteadoScene,
    mancha: manchaScene,
    sombra: sombraScene,
    tech: techScene,
    bicolor: bicolorScene,
  }

  return scanCard(ctx, scenes[ctx.style](ctx))
}


function buildContext({
  text,
  style,
  platform,
  logoSpace,
  logoDataUri,
  backgroundDataUri,
  title,
}) {
  const theme = themeFor(style)
  const { size, data } = createQrMatrix(text)
  const box = qrBoxFor(style, size)
  const { unit, originX, originY } = moduleGeometry(size, box)
  const center = qrCenterFor(style)
  const centerX = center.x
  const centerY = center.y
  const platformLogo = style === 'classic' ? '' : platform && platformIcon(platform, 1, 0, 0)
  const hasLogo = Boolean(logoSpace || logoDataUri || platformLogo)
  const matrixSpan = (box.size * size) / (size + QUIET_ZONE * 2)
  const logoSize = hasLogo ? effectiveLogoSize(box.size, matrixSpan) : 0
  const blocked = finderCells(size)
  const isBlocked = (x, y) => blocked.has(`${x},${y}`)
  const isDark = (x, y) => data[y * size + x] === 1 && !isBlocked(x, y)
  const isVisible = (x, y) =>
    isDark(x, y) && !(hasLogo && inCenterClear(x, y, size, unit, logoSize))

  return {
    text,
    style,
    platform,
    theme,
    size,
    box,
    unit,
    originX,
    originY,
    centerX,
    centerY,
    hasLogo,
    logoSize,
    logoDataUri,
    backgroundDataUri,
    seed: hashText(text),
    isDark,
    isVisible,
    title: resolveTitle(style, text, platform, title),
  }
}

export function buildQrSvg({
  text,
  style = 'classic',
  platform = null,
  explicitStyle = false,
  logoSpace = false,
  logoDataUri = null,
  backgroundDataUri = null,
  title = null,
  width = QR_SIZE,
} = {}) {
  const ctx = buildContext({
    text,
    style,
    platform,
    logoSpace,
    logoDataUri,
    backgroundDataUri,
    title,
  })

  const body = style === 'classic' ? classicQrCard(ctx) : fullBleedCard(ctx)
  const defs = style === 'classic' ? [] : scanDefs(ctx)
  const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${width}" viewBox="0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}" shape-rendering="geometricPrecision">${defsMarkup}${body}</svg>`
}

export async function renderQr({
  text,
  style = 'classic',
  platform = null,
  explicitStyle = false,
  logoImage = null,
  backgroundImage = null,
  title = null,
  outputSize = QR_SIZE,
} = {}) {
  const size = Number(outputSize) || QR_SIZE
  let logoDataUri = null
  let backgroundDataUri = null

  if (logoImage) {
    const prepared = await sharp(logoImage)
      .rotate()
      .resize(512, 512, { fit: 'cover' })
      .png()
      .toBuffer()
    logoDataUri = `data:image/png;base64,${prepared.toString('base64')}`
  }

  if (backgroundImage) {
    const prepared = await sharp(backgroundImage)
      .rotate()
      .resize(size, size, { fit: 'cover' })
      .jpeg({ quality: 82 })
      .toBuffer()
    backgroundDataUri = `data:image/jpeg;base64,${prepared.toString('base64')}`
  }

  const svg = buildQrSvg({
    text,
    style,
    platform,
    explicitStyle,
    logoSpace: Boolean(logoDataUri || (platform && style !== 'classic')),
    logoDataUri,
    backgroundDataUri,
    title,
    width: size,
  })

  return sharp(Buffer.from(svg)).png().toBuffer()
}
