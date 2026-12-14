import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPersonaPrompt,
  finalizeReply,
  isCannedReply,
  isSimpleGreeting,
  stripCannedOpening,
  stripRepeatedEmojiTail,
  stripSpeakerPrefix,
} from '../utils/persona.js'
import { detectVibe } from '../utils/vibe.js'

test('detecta saludos simples aunque vengan con prefijo de nombre', () => {
  assert.equal(isSimpleGreeting('[Alex]: hola'), true)
  assert.equal(isSimpleGreeting('¿Qué tal?'), true)
  assert.equal(isSimpleGreeting('hola, ¿me ayudas con el sticker?'), false)
})

test('reconoce respuestas canned y recorta su apertura', () => {
  const reply = '¿Qué tal, Alex Ángel? ¿Todo bien o qué show?'
  assert.equal(isCannedReply(reply), true)
  assert.equal(stripCannedOpening(reply), '')
  assert.equal(stripCannedOpening('¿Qué onda? pásame el sticker del perro'), 'pásame el sticker del perro')
})

test('el filtro final no deja pasar una respuesta canned a un saludo', () => {
  assert.equal(finalizeReply('¿Qué onda, Alex? ¿Qué se arma hoy o qué?', { question: 'hola' }), 'hola')
})

test('el filtro final conserva respuestas naturales', () => {
  const natural = 'va, mándame el link y te lo convierto'
  assert.equal(finalizeReply(natural, { question: 'hola' }), natural)
})

test('no repite la misma apertura que su respuesta anterior', () => {
  const history = [{ role: 'assistant', content: 'hola, ¿qué hay?' }]
  const reply = finalizeReply('hola, ¿qué hay?', { question: 'hola', history })
  assert.equal(reply, 'hola')
})

test('no repite el combo de emojis del remate anterior', () => {
  const history = [{ role: 'assistant', content: 'que oso 💀🔥' }]
  assert.equal(finalizeReply('otra cosa 💀🔥', { question: 'y ahora?', history }), 'otra cosa')
  assert.equal(finalizeReply('pero mira esto 🤡🔥', { question: 'y ahora?', history }), 'pero mira esto 🤡🔥')
  assert.equal(stripRepeatedEmojiTail('solo emojis 💀🔥', history), 'solo emojis')
  // Nunca deja la respuesta vacia si era solo el combo repetido.
  assert.equal(stripRepeatedEmojiTail('💀🔥', history), '💀🔥')
})

test('en modo evil no espeja saludos formales', () => {
  assert.equal(finalizeReply('¿Qué onda, Alex? ¿Todo bien?', { question: 'hola', evil: true }), '')
  assert.equal(
    finalizeReply('¿Qué onda? pásame el sticker', { question: 'hola', evil: true }),
    'pásame el sticker',
  )
})

test('detecta la vibra del chat', () => {
  assert.equal(detectVibe({ question: 'me robaron el celular, necesito ayuda' }).label, 'serio')
  assert.equal(detectVibe({ question: 'jajaja no manches' }).label, 'broma')
  assert.equal(detectVibe({ question: 'eres un inutil' }).label, 'duro')
})

test('el prompt de personalidad cambia con la vibra', () => {
  const serio = buildPersonaPrompt({ question: 'necesito ayuda con un problema' })
  const broma = buildPersonaPrompt({ question: 'jajaja qué risa' })
  assert.match(serio, /serio/i)
  assert.match(broma, /broma/i)
})

test('limpia el prefijo de nombre del historial', () => {
  assert.equal(stripSpeakerPrefix('[𝑳𝒖𝒊𝒔]: hola'), 'hola')
})
