import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseNoCrop, parseStickerArgs, secondsArg, stickerToolArgs } from '../utils/stickerargs.js'

test('parseStickerArgs: -c con rango explicito llega hasta el fin pedido', () => {
  assert.deepEqual(parseStickerArgs('-c 15 119'), {
    argsText: '',
    prioritizeDuration: true,
    start: 15,
    end: 119,
  })
  // La IA arma el texto con -c al final; el resultado debe ser el mismo.
  assert.deepEqual(parseStickerArgs('15 119 -c'), {
    argsText: '',
    prioritizeDuration: true,
    start: 15,
    end: 119,
  })
})

test('parseStickerArgs: "0:00 0:21" es de 0 a 21, no un rango 0-0', () => {
  assert.deepEqual(parseStickerArgs('0:00 0:21'), {
    argsText: '',
    prioritizeDuration: false,
    start: 0,
    end: 21,
  })
})

test('parseStickerArgs: sin -c el rango sigue siendo el mismo', () => {
  assert.deepEqual(parseStickerArgs('15 119'), {
    argsText: '',
    prioritizeDuration: false,
    start: 15,
    end: 119,
  })
})

test('parseStickerArgs: "completo"/"entero" activan el modo completo y no son nombre', () => {
  for (const word of ['completo', 'completa', 'entero', 'entera', 'todo el video']) {
    const parsed = parseStickerArgs(`${word} 15 119`)
    assert.equal(parsed.prioritizeDuration, true, word)
    assert.equal(parsed.start, 15, word)
    assert.equal(parsed.end, 119, word)
    assert.equal(parsed.argsText, '', word)
  }
})

test('parseStickerArgs: el nombre para guardar se conserva', () => {
  assert.deepEqual(parseStickerArgs('-c 15-119 mi sticker'), {
    argsText: 'mi sticker',
    prioritizeDuration: true,
    start: 15,
    end: 119,
  })
})

test('stickerToolArgs: la IA con completo:true agrega -c', () => {
  assert.equal(stickerToolArgs({ inicio: 15, fin: 119, completo: true }), '15 119 -c')
  assert.equal(stickerToolArgs({ inicio: 15, fin: 119, priorizar_duracion: true }), '15 119 -c')
  assert.equal(stickerToolArgs({ inicio: 15, fin: 119 }), '15 119')
})

test('stickerToolArgs -> parseStickerArgs: el rango de la IA no se pierde', () => {
  const args = stickerToolArgs({ inicio: 15, fin: '1:59', completo: true })
  assert.deepEqual(parseStickerArgs(args), {
    argsText: '',
    prioritizeDuration: true,
    start: 15,
    end: 119,
  })
})

test('stickerToolArgs: acepta tiempos tipo reloj y de minuto', () => {
  assert.equal(stickerToolArgs({ inicio: '0:15', fin: '1:59', completo: true }), '15 119 -c')
  assert.equal(stickerToolArgs({ fin: 'minuto 1:59' }), '0 119')
})

test('stickerToolArgs: enlace y nombre', () => {
  assert.equal(
    stickerToolArgs({ enlace: 'https://youtu.be/x', nombre: 'mi sticker' }),
    'https://youtu.be/x mi sticker',
  )
})

test('parseNoCrop: -n desactiva el recorte automatico de .s', () => {
  assert.equal(parseNoCrop('-n').noCrop, true)
  assert.equal(parseNoCrop('hola -n').noCrop, true)
  assert.equal(parseNoCrop('-normal').noCrop, false)
  assert.equal(parseNoCrop('').noCrop, false)
})

test('secondsArg: numeros, "10s", "1:20" y "minuto 1"', () => {
  assert.equal(secondsArg(10), 10)
  assert.equal(secondsArg('10s'), 10)
  assert.equal(secondsArg('1:20'), 80)
  assert.equal(secondsArg('minuto 1'), 60)
  assert.equal(secondsArg('1:02:03'), 3723)
  assert.equal(secondsArg('no es tiempo'), null)
})
