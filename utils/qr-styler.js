export {
  MAX_CHARS,
  QR_SIZE,
  CANVAS_SIZE,
  CARD_WIDTH,
  CARD_HEIGHT,
  CARD_X,
  CARD_Y,
  CARD_RADIUS,
  QR_AREA_SIZE,
  QR_AREA_X,
  QR_AREA_Y,
  QUIET_ZONE,
  LOGO_AREA_RATIO,
  QR_BOX_RATIO,
  CLASSIC_MATRIX_RATIO,
  SCAN_MATRIX_RATIO,
  MIN_MATRIX_AREA_RATIO,
  ERROR_CORRECTION_LEVEL,
  MODULE_FILL_RATIO,
  LIQUID_STROKE_RATIO,
  LIQUID_DOT_RADIUS,
  CLASSIC_CANVAS,
  CLASSIC_BACKGROUND,
  CLASSIC_INK,
  CLASSIC_FRAME_WIDTH,
  INSTAGRAM_GRADIENT,
  PLATFORM_PALETTES,
  FULL_BLEED_STYLES,
  themeFor,
} from './qr/constants.js'

export { detectPlatform, titleFor, parseQrArgs, paletteFor } from './qr/theme.js'

export { logoBoxSize, createQrMatrix, qrBoxSizeFor, matrixAreaRatio } from './qr/geometry.js'

export { buildQrSvg, renderQr } from './qr/render.js'
