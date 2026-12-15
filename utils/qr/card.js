import {
  APP_GRADIENT,
  BADGE_ACCENT,
  BICOLOR_A,
  BICOLOR_B,
  CANVAS_SIZE,
  CARD_HEIGHT,
  CARD_Y,
  CLASSIC_BACKGROUND,
  CLASSIC_CANVAS,
  CLASSIC_FRAME_WIDTH,
  CLASSIC_INK,
  DEGRADADO_GRADIENT,
  NEON_GRADIENT,
  ORO_GRADIENT,
  TECH_ACCENT,
  VISOR_ACCENT,
} from './constants.js'
import { finderOrigins } from './geometry.js'
import { finderMarkup, findersMarkup } from './finders.js'
import { logoLayer } from './logo.js'
import { liquidModules, modulesMarkup } from './modules.js'
import { finderSafePath, scanPanel } from './scan.js'
import { SCENES } from './scenes.js'
import { escapeXml, linearGradient, radialGradient } from './svg.js'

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
export function scanDefs(ctx) {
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
export function classicQrCard(ctx) {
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

export function fullBleedCard(ctx) {
  return scanCard(ctx, SCENES[ctx.style](ctx))
}