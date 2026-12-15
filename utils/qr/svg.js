export function escapeXml(value) {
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

export function linearGradient(id, colors, { x1 = 0, y1 = 0, x2 = 0, y2 = 0 } = {}) {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${gradientStops(colors)}</linearGradient>`
}

export function radialGradient(id, colors, { cx = 0, cy = 0, r = 1 } = {}) {
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${gradientStops(colors)}</radialGradient>`
}
export function hashText(text) {
  let hash = 2166136261
  const value = String(text || '')
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}
