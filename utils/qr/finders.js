import { BICOLOR_A, BICOLOR_B, FULL_BLEED_STYLES } from './constants.js'
import { FINDER, finderOrigins } from './geometry.js'

export function finderMarkup(origin, { unit, originX, originY, color, rxOuter = 18, rxInner = 10 }) {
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

export function findersMarkup(ctx, { color = ctx.theme.finder, circular = false } = {}) {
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
