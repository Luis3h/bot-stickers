import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockSeconds, parseLeadingWindow, parseNaturalWindow } from '../utils/timewindow.js'

test('parseLeadingWindow: segundos al inicio del comando', () => {
  assert.deepEqual(parseLeadingWindow('10'), { start: 10, end: null, rest: '' })
  assert.deepEqual(parseLeadingWindow('10 mi sticker'), {
    start: 10,
    end: null,
    rest: 'mi sticker',
  })
})

test('parseLeadingWindow: rango con espacio, guion o dos puntos', () => {
  for (const text of ['10 20', '10-20', '10:20', '10 a 20', '10s 20s']) {
    assert.deepEqual(parseLeadingWindow(text), { start: 10, end: 20, rest: '' }, text)
  }
  assert.deepEqual(parseLeadingWindow('10-20 mi sticker'), {
    start: 10,
    end: 20,
    rest: 'mi sticker',
  })
})

test('parseLeadingWindow: dos marcas de reloj son inicio y fin, no un rango 0-0', () => {
  assert.deepEqual(parseLeadingWindow('0:00 0:21'), { start: 0, end: 21, rest: '' })
  assert.deepEqual(parseLeadingWindow('0:00-0:21'), { start: 0, end: 21, rest: '' })
  assert.deepEqual(parseLeadingWindow('0:00 hasta 0:21'), { start: 0, end: 21, rest: '' })
  assert.deepEqual(parseLeadingWindow('1:59 2:30 mi sticker'), {
    start: 119,
    end: 150,
    rest: 'mi sticker',
  })
  // Una sola marca sigue siendo un rango de segundos (documentado en .ss).
  assert.deepEqual(parseLeadingWindow('10:20'), { start: 10, end: 20, rest: '' })
})

test('parseLeadingWindow: decimales y sin rango', () => {
  assert.deepEqual(parseLeadingWindow('7,5 12.25'), { start: 7.5, end: 12.25, rest: '' })
  assert.equal(parseLeadingWindow('nombre sin numeros'), null)
  assert.equal(parseLeadingWindow(''), null)
})

test('parseNaturalWindow: frases comunes en segundos y minutos', () => {
  assert.deepEqual(
    parseNaturalWindow('hazme un sticker del segundo 10 al 20 de este video'),
    { start: 10, end: 20 },
  )
  assert.deepEqual(parseNaturalWindow('desde el minuto 1'), { start: 60, end: null })
  assert.deepEqual(parseNaturalWindow('del minuto 1 al 2'), { start: 60, end: 120 })
  assert.deepEqual(parseNaturalWindow('los primeros 15 segundos'), { start: 0, end: 15 })
  assert.deepEqual(parseNaturalWindow('hasta el segundo 30'), { start: 0, end: 30 })
  assert.deepEqual(parseNaturalWindow('10 al 20'), { start: 10, end: 20 })
})

test('parseNaturalWindow: desde X hasta el final va de X al final', () => {
  assert.deepEqual(parseNaturalWindow('desde el segundo 15 hasta el final'), {
    start: 15,
    end: null,
  })
  assert.deepEqual(parseNaturalWindow('del segundo 15 hasta el final del video'), {
    start: 15,
    end: null,
  })
  assert.deepEqual(parseNaturalWindow('desde el minuto 1 hasta el final'), {
    start: 60,
    end: null,
  })
  assert.deepEqual(parseNaturalWindow('del 20 al final'), { start: 20, end: null })
  // Sin "desde/del" sigue significando "hasta ese segundo".
  assert.deepEqual(parseNaturalWindow('hasta el segundo 30'), { start: 0, end: 30 })
})

test('parseNaturalWindow: no inventa rangos sin contexto de tiempo', () => {
  assert.equal(parseNaturalWindow('hazme un sticker de este video'), null)
  assert.equal(parseNaturalWindow('sticker del video 2 para el grupo 3'), null)
  assert.equal(parseNaturalWindow('animao https://youtu.be/abc?t=30'), null)
  assert.equal(parseNaturalWindow(''), null)
})

test('parseNaturalWindow: "minuto 1:59" es 119 s, no un rango 1-59', () => {
  assert.deepEqual(parseNaturalWindow('Desde el segundo 15 hasta el minuto 1:59'), {
    start: 15,
    end: 119,
  })
  assert.deepEqual(parseNaturalWindow('hasta el minuto 1:59'), { start: 0, end: 119 })
  assert.deepEqual(parseNaturalWindow('del minuto 1:30 al 2:00'), { start: 90, end: 120 })
  assert.deepEqual(parseNaturalWindow('desde 1:02:03'), { start: 3723, end: null })
})

test('clockSeconds: m:ss y h:mm:ss', () => {
  assert.equal(clockSeconds('1:59'), 119)
  assert.equal(clockSeconds('10:20'), 620)
  assert.equal(clockSeconds('1:02:03'), 3723)
  assert.equal(clockSeconds('1:75'), null)
  assert.equal(clockSeconds('hola'), null)
})
