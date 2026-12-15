import { QUIET_ZONE, themeFor } from './constants.js'
import {
  createQrMatrix,
  effectiveLogoSize,
  finderCells,
  inCenterClear,
  moduleGeometry,
  qrBoxFor,
  qrCenterFor,
} from './geometry.js'
import { platformIcon } from './logo.js'
import { hashText } from './svg.js'
import { titleFor } from './theme.js'

function resolveTitle(style, text, platform, title) {
  if (title) return title
  if (style === 'badge') return 'SCAN ME'
  if (style === 'memphis') return 'SCAN HERE'
  if (style === 'neon') return 'SCAN ME'
  if (style === 'app') return 'SCAN ME'
  if (style === '3d') return 'SCAN ME'
  return titleFor(text, null, platform)
}
export function buildContext({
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
