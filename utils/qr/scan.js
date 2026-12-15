import { CANVAS_SIZE } from './constants.js'
import { FINDER, finderOrigins } from './geometry.js'
import { seededRandom } from './svg.js'

export function circularDecorations(centerX, centerY, radius, squareHalf, seed) {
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
export function scanPanel(ctx) {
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
export function finderSafePath(ctx, pad = 0.65) {
  const outer = `M0 0H${CANVAS_SIZE}V${CANVAS_SIZE}H0Z`
  const holes = finderOrigins(ctx.size).map((origin) => {
    const x = ctx.originX + (origin.x - pad) * ctx.unit
    const y = ctx.originY + (origin.y - pad) * ctx.unit
    const side = (FINDER + pad * 2) * ctx.unit
    return `M${x.toFixed(2)} ${y.toFixed(2)}H${(x + side).toFixed(2)}V${(y + side).toFixed(2)}H${x.toFixed(2)}Z`
  })
  return outer + holes.join('')
}
// Lineas laser: siempre recortadas por finderSafeClip, aunque crucen la matriz.
export function laserMarkup(ctx, {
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
