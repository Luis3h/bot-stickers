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

export const NEON_GRADIENT = ['#00f2fe', '#4facfe', '#00f5a0']
const BADGE_BACKGROUND = ['#1a237e', '#0d1352']
const BADGE_CODE = ['#1a237e', '#0072ff']
export const BADGE_ACCENT = ['#00c6ff', '#0072ff']
const MEMPHIS_BACKGROUND = ['#fdf6e3', '#ffe8d6']
const MEMPHIS_CODE = ['#1a237e', '#ff6b6b']
const RELIEF_BACKGROUND = ['#e0e5ec', '#cfd8e3']
const RELIEF_CODE = ['#2d3748', '#4a5568']
const APP_BACKGROUND = ['#eef2ff', '#e0e7ff']
export const APP_GRADIENT = ['#6a11cb', '#2575fc']
const MOSAIC_GRADIENT = ['#ff6b6b', '#4ecdc4']
const LIQUID_GRADIENT = ['#ff512f', '#dd2476']
const CIRCULAR_GRADIENT = ['#ff7a18', '#dc2743', '#7b2ff7']
export const DEGRADADO_GRADIENT = ['#ff6a00', '#ee0979', '#6a11cb']
const DEGRADADO_BACKGROUND = ['#1b1035', '#3a0d4e']
const AZUL_GRADIENT = ['#00c6ff', '#0072ff']
const VERDE_GRADIENT = ['#1DB954', '#0f9b0f']
const PHOTO_GRADIENT = ['#0b0b12', '#2b2b3a']
const PHOTO_CODE = ['#111827', '#374151']

const HEXAGONO_BACKGROUND = ['#FBF7EF', '#F3E3C3']
const HEXAGONO_CODE = ['#7C2D12', '#B45309']
const VISOR_BACKGROUND = ['#050B16', '#0B1F35']
const VISOR_CODE = ['#0B3A53', '#0E7490']
export const VISOR_ACCENT = ['#22D3EE', '#0EA5E9']
const CYBER_BACKGROUND = ['#0B0714', '#1B0B2E']
const CYBER_CODE = ['#4C1D95', '#0E7490']
const CYBER_ACCENT = ['#F0ABFC', '#22D3EE']
const ORO_BACKGROUND = ['#FBF6EA', '#EFDDB5']
export const ORO_GRADIENT = ['#8C6A1F', '#C9A227', '#F0D477']
const ORO_CODE = ['#6B4E16', '#B8860B']
const PUNTEADO_BACKGROUND = ['#FDF2F8', '#FCE7F3']
const PUNTEADO_CODE = ['#9D174D', '#DB2777']
const MANCHA_BACKGROUND = ['#F0FDFA', '#FEF3C7']
const MANCHA_CODE = ['#134E4A', '#0F766E']
const SOMBRA_BACKGROUND = ['#E2E8F0', '#CBD5E1']
const SOMBRA_CODE = ['#0F172A', '#334155']
const TECH_BACKGROUND = ['#0B2545', '#123B63']
const TECH_CODE = ['#0C4A6E', '#075985']
export const TECH_ACCENT = ['#38BDF8', '#0EA5E9']
const BICOLOR_BACKGROUND = ['#CCFBF1', '#EDE9FE']
export const BICOLOR_A = '#0F766E'
export const BICOLOR_B = '#6D28D9'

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
