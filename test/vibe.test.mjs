import test from 'node:test'
import assert from 'node:assert/strict'
import { detectVibe } from '../utils/vibe.js'

test('detectVibe: tema serio se detecta', () => {
  const vibe = detectVibe({ question: 'me robaron el celular y necesito ayuda con la poli' })
  assert.equal(vibe.label, 'serio')
  assert.ok(vibe.line)
})

test('detectVibe: broma con jajaja', () => {
  const vibe = detectVibe({ question: 'jajaja que chévere, me cago de risa' })
  assert.equal(vibe.label, 'broma')
  assert.ok(vibe.line)
})

test('detectVibe: insulto se detecta como modo duro', () => {
  const vibe = detectVibe({ question: 'eres un inutil' })
  assert.equal(vibe.label, 'duro')
  assert.ok(vibe.line)
})

test('detectVibe: peticion de comando neutra no cambia la vibe', () => {
  const vibe = detectVibe({ question: 'dame un sticker' })
  assert.equal(vibe.label, null)
  assert.equal(vibe.line, null)
})

test('detectVibe: la vibe se arma sola desde el historial del chat', () => {
  const vibe = detectVibe({
    question: 'dale',
    history: [
      { role: 'user', content: 'jajaja el pixelbot si es un crack' },
      { role: 'assistant', content: 'jajaja crack' },
    ],
  })
  assert.equal(vibe.label, 'broma')
})
