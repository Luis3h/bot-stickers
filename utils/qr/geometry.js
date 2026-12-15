import QRCode from 'qrcode'
import {
  CANVAS_SIZE,
  CARD_WIDTH,
  CLASSIC_MATRIX_RATIO,
  ERROR_CORRECTION_LEVEL,
  FULL_BLEED_STYLES,
  LOGO_AREA_RATIO,
  QR_AREA_SIZE,
  QR_AREA_X,
  QR_AREA_Y,
  QR_BOX_RATIO,
  QUIET_ZONE,
  SCAN_MATRIX_RATIO,
} from './constants.js'

export const FINDER = 7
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
export function logoBoxSize(areaSize = QR_AREA_SIZE) {
  return Math.floor(Number(areaSize) * Math.sqrt(LOGO_AREA_RATIO))
}

export function createQrMatrix(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: ERROR_CORRECTION_LEVEL })
  return { size: qr.modules.size, data: qr.modules.data, version: qr.version }
}
export function finderOrigins(size) {
  return [
    { x: 0, y: 0, id: 'tl' },
    { x: size - FINDER, y: 0, id: 'tr' },
    { x: 0, y: size - FINDER, id: 'bl' },
  ]
}

export function finderCells(size) {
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
export function qrCenterFor(style) {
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

export function qrBoxFor(style, matrixSize = null) {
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

export function moduleGeometry(size, box) {
  const across = size + QUIET_ZONE * 2
  const unit = box.size / across
  return {
    unit,
    originX: box.x + QUIET_ZONE * unit,
    originY: box.y + QUIET_ZONE * unit,
  }
}

export function effectiveLogoSize(boxSize, matrixSpan) {
  const maxByCanvas = logoBoxSize(QR_AREA_SIZE)
  const maxByArea = logoBoxSize(matrixSpan)
  const maxByBalance = Math.round(boxSize * 0.42)
  return Math.min(maxByCanvas, maxByArea, maxByBalance)
}

export function inCenterClear(x, y, size, unit, logoSize) {
  const half = (logoSize / 2 + unit * 1.2) / unit
  const center = size / 2
  return Math.abs(x + 0.5 - center) < half && Math.abs(y + 0.5 - center) < half
}
