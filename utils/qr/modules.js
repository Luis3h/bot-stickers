import {
  BICOLOR_A,
  BICOLOR_B,
  LIQUID_DOT_RADIUS,
  LIQUID_STROKE_RATIO,
  MODULE_FILL_RATIO,
} from './constants.js'
import { seededRandom } from './svg.js'

export function liquidModules(ctx, { color = 'url(#qrGradient)', strokeScale = LIQUID_STROKE_RATIO, dotScale = LIQUID_DOT_RADIUS } = {}) {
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

export function modulesMarkup(ctx, options = {}) {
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
