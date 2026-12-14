import { test } from 'node:test'
import assert from 'node:assert/strict'
import config from '../config.js'
import {
  buildEvilPersonalityPrompt,
  decorateEvilReply,
  EVIL_PERSONALITY_PROMPT,
  stripTrailingLaughs,
} from '../utils/evil.js'

test('la personalidad malvada es igualitaria y no nombra personas', () => {
  const prompt = buildEvilPersonalityPrompt({ creatorName: 'Alex', bullyTarget: 'Francisco' })
  assert.match(prompt, /MODO EVIL/)
  assert.match(prompt, /aplica por igual a todos/)
  assert.doesNotMatch(prompt, /\b(Alex|Francisco|Pacho|Pancho|Cisco|creador)\b/i)
})

test('la personalidad malvada prohibe saludos formales', () => {
  const prompt = buildEvilPersonalityPrompt()
  assert.match(prompt, /Nunca con un saludo/)
  assert.match(prompt, /papiadas con factos/)
})

test('las burlas no se dirigen a una persona fija', () => {
  assert.doesNotMatch(EVIL_PERSONALITY_PROMPT, /OBJETIVO PREFERIDO/)
})

test('el prompt evil no fija una lista de emojis', () => {
  assert.match(EVIL_PERSONALITY_PROMPT, /No hay lista fija/)
  assert.doesNotMatch(EVIL_PERSONALITY_PROMPT, /\p{Extended_Pictographic}/u)
})

test('el prompt base pide estilo Meta IA sin combos fijos ni personas concretas', () => {
  const prompt = config.ai.systemPrompt
  assert.match(prompt, /Meta IA/)
  assert.doesNotMatch(prompt, /\p{Extended_Pictographic}/u)
  assert.match(prompt, /modo malvado esta APAGADO/i)
  assert.doesNotMatch(prompt, /\b(Alex|Francisco|creador)\b/i)
})

test('la personalidad malvada mantiene los limites duros', () => {
  for (const word of ['slurs', 'racismo', 'amenazas reales', 'contenido sexual']) {
    assert.ok(EVIL_PERSONALITY_PROMPT.includes(word), word)
  }
})

test('quita las risas repetidas del final y conserva los emojis', () => {
  assert.equal(stripTrailingLaughs('que oso jajaja'), 'que oso')
  assert.equal(stripTrailingLaughs('que oso jajajaja 😂'), 'que oso 😂')
  assert.equal(stripTrailingLaughs('jajaja'), '')
  assert.equal(stripTrailingLaughs('normal, sin risa'), 'normal, sin risa')
})

test('decorateEvilReply quita risas finales sin forzar emojis aleatorios', () => {
  assert.equal(decorateEvilReply('que oso andar de mal humor jajaja'), 'que oso andar de mal humor')
  assert.equal(decorateEvilReply('que oso 💀'), 'que oso 💀')
})
