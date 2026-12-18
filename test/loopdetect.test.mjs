import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findLoop, findSubLoop, isAlmostStatic } from '../utils/loopdetect.js'

const SIZE = 48

function frame(phase) {
  const out = new Uint8Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      out[y * SIZE + x] = (x * 5 + y * 3 + phase * 17) & 255
    }
  }
  return out
}

function noiseFrame(seed) {
  let state = seed >>> 0
  const out = new Uint8Array(SIZE * SIZE)
  for (let i = 0; i < out.length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    out[i] = state >>> 24
  }
  return out
}

function repeat(clip, times) {
  const frames = []
  for (let i = 0; i < times; i += 1) frames.push(...clip)
  return frames
}

// Fondo con degradado horizontal: al desplazarlo un pixel cambia poco entre
// fotogramas seguidos, pero mucho respecto al primero.
function gradientFrame(shift = 0) {
  const out = new Uint8Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) out[y * SIZE + x] = ((x + shift) % SIZE) * 5
  }
  return out
}

// Ruido de compresion: +/-1 por pixel sobre el mismo fondo.
function jitterFrame(base, seed) {
  let state = seed >>> 0
  const out = Uint8Array.from(base)
  for (let i = 0; i < out.length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    out[i] = Math.max(0, Math.min(255, out[i] + ((state >>> 24) % 3) - 1))
  }
  return out
}

function loopClip(length) {
  return Array.from({ length }, (_, index) => frame(index))
}

test('isAlmostStatic: un video congelado con ruido de compresion se trata como foto', () => {
  const base = gradientFrame()
  const frames = Array.from({ length: 120 }, (_, index) => jitterFrame(base, index + 1))

  assert.equal(isAlmostStatic(frames, 12), true)
})

test('isAlmostStatic: un desplazamiento lento no se confunde con una foto', () => {
  // 1 pixel cada 6 fotogramas: entre frames seguidos casi no se nota, pero el
  // contenido se mueve. Antes se mandaba como sticker estatico con audio.
  const frames = Array.from({ length: 180 }, (_, index) =>
    gradientFrame(Math.floor(index / 6)),
  )

  assert.equal(isAlmostStatic(frames, 12), false)
})

test('findLoop: video que es el mismo clip repetido se queda en un ciclo', () => {
  const loop = findLoop(repeat(loopClip(10), 4), 10)

  assert.ok(loop)
  assert.equal(loop.loopSeconds, 1)
  assert.equal(loop.introSeconds, 0)
  assert.equal(loop.videoSeconds, 1)
  assert.equal(loop.savedSeconds, 3)
  assert.equal(loop.cycles, 4)
})

test('findLoop: conserva la intro y recorta solo las repeticiones', () => {
  const intro = Array.from({ length: 10 }, (_, index) => noiseFrame(index + 1))
  const frames = [...intro, ...repeat(loopClip(10), 3)]

  const loop = findLoop(frames, 10)

  assert.ok(loop)
  assert.equal(loop.loopSeconds, 1)
  assert.equal(loop.introSeconds, 1)
  assert.equal(loop.videoSeconds, 2)
  assert.equal(loop.savedSeconds, 2)
})

test('findLoop: un video que no se repite no se recorta', () => {
  const frames = Array.from({ length: 40 }, (_, index) => noiseFrame(index + 1))
  assert.equal(findLoop(frames, 10), null)
})

test('findLoop: un video congelado no se recorta', () => {
  const staticFrame = noiseFrame(7)
  const frames = Array.from({ length: 40 }, () => staticFrame)
  assert.equal(findLoop(frames, 10), null)
})

test('findLoop: un cierre estatico al final no se confunde con un bucle', () => {
  const black = noiseFrame(99)
  const moving = Array.from({ length: 20 }, (_, index) => noiseFrame(index + 1))
  const frames = [...moving, ...Array.from({ length: 30 }, () => black)]

  assert.equal(findLoop(frames, 10), null)
})

test('findLoop: si el ahorro es pequeno no vale la pena recortar', () => {
  const intro = Array.from({ length: 70 }, (_, index) => noiseFrame(index + 1))
  const frames = [...intro, ...repeat(loopClip(10), 2)]

  assert.equal(findLoop(frames, 10), null)
})

test('findLoop: un ciclo muy corto se agrupa en el minimo de 0.4 s', () => {
  const frames = repeat(loopClip(2), 30) // 2 frames a 10 fps = 0.2 s
  const loop = findLoop(frames, 10)

  assert.ok(loop)
  assert.equal(loop.loopSeconds, 0.4)
  assert.ok(loop.videoSeconds < 1)
})

// El cuerpo dibuja un blob que gira; la boca y el texto se sobrescriben con
// ruido distinto en cada repeticion, como en un video con lip-sync o subtitulos.
function blobFrame(phase, cycleLength) {
  const out = new Uint8Array(SIZE * SIZE)
  const angle = (phase / cycleLength) * Math.PI * 2
  const cx = 24 + Math.round(11 * Math.cos(angle))
  const cy = 24 + Math.round(11 * Math.sin(angle))

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const dx = x - cx
      const dy = y - cy
      out[y * SIZE + x] = Math.max(0, 255 - Math.sqrt(dx * dx + dy * dy) * 10)
    }
  }

  return out
}

function overlay(base, seed, x0, y0, width, height) {
  const out = Uint8Array.from(base)
  let state = seed >>> 0

  for (let y = y0; y < y0 + height; y += 1) {
    for (let x = x0; x < x0 + width; x += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      out[y * SIZE + x] = state >>> 24
    }
  }

  return out
}

function animatedVideo({ intro = 30, cycle = 50, repeats = 3 } = {}) {
  const frames = Array.from({ length: intro }, (_, index) => noiseFrame(index + 1))

  for (let repeat = 0; repeat < repeats; repeat += 1) {
    for (let i = 0; i < cycle; i += 1) {
      let frame = blobFrame(i, cycle)
      frame = overlay(frame, repeat * 7919 + i + 1, 20, 14, 8, 6) // boca
      frame = overlay(frame, repeat * 7919 + i + 101, 6, 38, 24, 6) // texto
      frames.push(frame)
    }
  }

  return frames
}

test('findSubLoop: detecta el ciclo del cuerpo aunque cambien boca y texto', () => {
  const frames = animatedVideo()

  // El detector global es demasiado estricto con la boca/texto variables.
  assert.equal(findLoop(frames, 10), null)

  const loop = findSubLoop(frames, 10)

  assert.ok(loop)
  assert.equal(loop.subclip, true)
  assert.equal(loop.loopSeconds, 5)
  // Empieza despues de la intro (5 s), no en el primer tramo.
  assert.equal(loop.videoStart, 5)
})

test('findSubLoop: sin repeticion no se recorta nada', () => {
  const frames = Array.from({ length: 200 }, (_, index) => noiseFrame(index + 1))
  assert.equal(findSubLoop(frames, 10), null)
})

test('findSubLoop: una boca que cambia con el cuerpo quieto no es un bucle', () => {
  const body = blobFrame(0, 50)
  const frames = Array.from({ length: 180 }, (_, index) =>
    overlay(body, index + 1, 20, 14, 8, 6),
  )

  assert.equal(findSubLoop(frames, 10), null)
})

test('findSubLoop: tolera que el periodo varie un frame entre repeticiones', () => {
  const frames = animatedVideo()
  frames.splice(80, 0, frames[80]) // segundo ciclo un frame mas largo

  const loop = findSubLoop(frames, 10)

  assert.ok(loop)
  assert.ok(Math.abs(loop.loopSeconds - 5) <= 0.2)
})

test('findSubLoop: el video congelado no se recorta', () => {
  const staticFrame = noiseFrame(7)
  const frames = Array.from({ length: 120 }, () => staticFrame)
  assert.equal(findSubLoop(frames, 10), null)
})
