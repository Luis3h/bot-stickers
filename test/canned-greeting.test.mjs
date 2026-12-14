import test from 'node:test'
import assert from 'node:assert/strict'
import { avoidCannedGreeting } from '../commands/ia.js'

const actualCannedReplies = [
  '¿Qué onda, Alex! ¿Qué se arma hoy o qué?',
  '¿Qué onda, Alex? ¿Qué se armó o qué?',
  '¿Qué tal, Alex Ángel? ¿Todo bien o qué show?',
  'qué onda Alex Ángel, ¿qué se arma hoy o qué?',
]

test('saludo simple reemplaza aperturas sociales canned por un espejo natural', () => {
  for (const reply of actualCannedReplies) {
    assert.equal(avoidCannedGreeting(reply, 'hola'), 'hola')
  }
})

test('no repite el mismo saludo si ya lo uso en la respuesta anterior', () => {
  const reply = avoidCannedGreeting('¿Qué onda? ¿Todo bien o qué show?', 'hola', [
    { role: 'assistant', content: 'hola' },
  ])
  assert.notEqual(reply, 'hola')
  assert.equal(reply, 'buenas')
})

test('no altera respuestas naturales ni mensajes que no son saludos simples', () => {
  assert.equal(avoidCannedGreeting('Claro, aquí estoy.', 'hola'), 'Claro, aquí estoy.')
  assert.equal(
    avoidCannedGreeting('¿Qué tal? ¿Todo bien?', '¿qué tal está mi reunión?'),
    '¿Qué tal? ¿Todo bien?',
  )
})
