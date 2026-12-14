import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTools,
  claimsActionDone,
  inferRequestedTool,
  needsActionRetry,
  requestsAction,
} from '../utils/aitools.js'

const COMMANDS = [
  { name: 'qr', description: 'Genera un QR', usage: '.qr <texto>' },
  { name: 'clima', description: 'Clima actual', usage: '.clima [ciudad]' },
  { name: 'poll', description: 'Crea una encuesta', usage: '.poll <pregunta> | <opción1> | <opción2>' },
  { name: 'cerrarpoll', description: 'Cierra una encuesta', usage: '.cerrarpoll <id>' },
  { name: 'traducir', description: 'Traduce texto', usage: '.traducir <idioma> <texto>' },
  { name: 'afk', description: 'Modo AFK', usage: '.afk [motivo]' },
  { name: 'ship', description: 'Compatibilidad', usage: '.ship <a> y <b>' },
  { name: 'ruleta', description: 'Ruleta del grupo', usage: '.ruleta [reto]' },
  { name: 'write', description: 'Sticker con texto', usage: '.write <texto>' },
  { name: 'tts', description: 'Texto a voz', usage: '.tts <texto>' },
  { name: 's', description: 'Sticker desde media', usage: '.s' },
  { name: 'ss', description: 'Sticker con sonido', usage: '.ss <enlace>' },
  { name: 'mp3', description: 'Extrae el audio', usage: '.mp3 [nombre]' },
  { name: 'img', description: 'Genera imagen', usage: '.img <descripcion>' },
  { name: 'reset', description: 'Reinicia memoria', usage: '.reset', ai: false },
]

function toolNames(tools) {
  return tools.map((tool) => tool.function.name)
}

test('buildTools registra las herramientas accionables del bot', () => {
  const names = toolNames(buildTools(COMMANDS, { searchEnabled: false }))

  for (const expected of ['qr', 'clima', 'poll', 'votar_encuesta', 'cerrarpoll', 'traducir', 'afk', 'ship', 'ruleta', 'write', 'tts', 's', 'ss', 'mp3', 'img', 'generar_imagen', 'reenviar_mensaje']) {
    assert.ok(names.includes(expected), `falta la herramienta ${expected}`)
  }
})

test('buildTools usa un esquema propio para extraer el audio (mp3)', () => {
  const tools = buildTools(COMMANDS, { searchEnabled: false })
  const mp3 = tools.find((tool) => tool.function.name === 'mp3')

  assert.ok(mp3)
  assert.deepEqual(Object.keys(mp3.function.parameters.properties), ['nombre'])
  assert.deepEqual(mp3.function.parameters.required, [])
  // Solo hay una herramienta con ese nombre: el comando generico no se duplica.
  assert.equal(tools.filter((tool) => tool.function.name === 'mp3').length, 1)
})

test('buildTools define reenviar_mensaje con una busqueda opcional', () => {
  const tools = buildTools(COMMANDS, { searchEnabled: false })
  const forward = tools.find((tool) => tool.function.name === 'reenviar_mensaje')

  assert.ok(forward)
  assert.deepEqual(forward.function.parameters.required, [])
  assert.ok(forward.function.parameters.properties.busqueda)
})

test('buildTools usa un esquema propio para el sticker con sonido', () => {
  const tools = buildTools(COMMANDS, { searchEnabled: false })
  const ss = tools.find((tool) => tool.function.name === 'ss')

  assert.ok(ss)
  assert.deepEqual(Object.keys(ss.function.parameters.properties).sort(), [
    'completo',
    'enlace',
    'fin',
    'inicio',
    'nombre',
    'priorizar_duracion',
  ])
})

test('buildTools define la herramienta votar_encuesta con opcion obligatoria', () => {
  const tools = buildTools(COMMANDS, { searchEnabled: false })
  const vote = tools.find((tool) => tool.function.name === 'votar_encuesta')

  assert.ok(vote)
  assert.deepEqual(vote.function.parameters.required, ['opcion'])
  assert.ok(vote.function.parameters.properties.opcion)
  assert.ok(vote.function.parameters.properties.encuesta_id)
})

test('buildTools oculta los comandos [solo creador] salvo que se permitan', () => {
  const normal = toolNames(buildTools(COMMANDS, { searchEnabled: false }))
  const restricted = toolNames(buildTools(COMMANDS, { searchEnabled: false, allowRestrictedTools: true }))

  assert.equal(normal.includes('reset'), false)
  assert.equal(restricted.includes('reset'), true)
})

test('buildTools solo agrega buscar si la busqueda esta habilitada', () => {
  assert.equal(toolNames(buildTools(COMMANDS, { searchEnabled: false })).includes('buscar'), false)
  assert.equal(toolNames(buildTools(COMMANDS, { searchEnabled: true })).includes('buscar'), true)
})

test('buildTools solo agrega herramientas de PC con permiso', () => {
  const normal = toolNames(buildTools(COMMANDS, { searchEnabled: false }))
  const pc = toolNames(buildTools(COMMANDS, { searchEnabled: false, allowPcTools: true }))

  assert.equal(normal.some((name) => name.startsWith('pc_')), false)
  for (const expected of ['pc_listar', 'pc_leer', 'pc_buscar', 'pc_editar', 'pc_escribir']) {
    assert.ok(pc.includes(expected), `falta la herramienta ${expected}`)
  }
})

test('inferRequestedTool entiende pedidos naturales', () => {
  const names = toolNames(buildTools(COMMANDS, { searchEnabled: false }))

  assert.equal(inferRequestedTool('Crea un qr que diga Bienvenido a la patria milagro', names), 'qr')
  assert.equal(inferRequestedTool('¿Cómo está el clima en Bogotá?', names), 'clima')
  assert.equal(inferRequestedTool('haz una encuesta para el sábado', names), 'poll')
  assert.equal(inferRequestedTool('vota por la opción 2 en la encuesta', names), 'votar_encuesta')
  assert.equal(inferRequestedTool('vota por "Sí"', names), 'votar_encuesta')
  assert.equal(inferRequestedTool('traduce esto al inglés', names), 'traducir')
  assert.equal(inferRequestedTool('hazme un sticker con texto que diga hola', names), 'write')
  assert.equal(inferRequestedTool('hazme un sticker de este video', names), 'ss')
  assert.equal(inferRequestedTool('extrae el audio de este video', names), 'mp3')
  assert.equal(inferRequestedTool('pásalo a mp3', names), 'mp3')
  assert.equal(inferRequestedTool('saca el sonido de este sticker', names), 'mp3')
  assert.equal(inferRequestedTool('genera una imagen de un gato', names), 'generar_imagen')
  assert.equal(inferRequestedTool('reenvía esto al grupo', names), 'reenviar_mensaje')
  assert.equal(inferRequestedTool('forward that message', names), 'reenviar_mensaje')
  assert.equal(inferRequestedTool('hola, cómo estás', names), null)
})

test('requestsAction distingue una orden de una pregunta informativa', () => {
  assert.equal(requestsAction('Crea un qr que diga hola'), true)
  assert.equal(requestsAction('mándame una nota de voz'), true)
  assert.equal(requestsAction('¿Qué es un QR?'), false)
  assert.equal(requestsAction('explícame cómo se usa el clima'), false)
  assert.equal(requestsAction('hola banda'), false)
})

test('claimsActionDone detecta afirmaciones de acciones ya hechas', () => {
  assert.equal(claimsActionDone('Listo, ahí tienes la postal para recibir al que aparezca después de mil años'), true)
  assert.equal(claimsActionDone('Ya te lo envié'), true)
  assert.equal(claimsActionDone('Aquí está tu QR'), true)
  assert.equal(claimsActionDone('jaja qué chistoso'), false)
  assert.equal(claimsActionDone('No pude generar el QR'), false)
})

test('needsActionRetry exige la herramienta correcta cuando el modelo finge', () => {
  const names = toolNames(buildTools(COMMANDS, { searchEnabled: false }))

  assert.equal(
    needsActionRetry({
      question: 'Crea un qr que diga Bienvenido a la patria milagro',
      answer: 'Listo, ahí tienes la postal para recibir al que aparezca después de mil años',
      usedTools: false,
      toolNames: names,
    }),
    'qr',
  )

  assert.equal(
    needsActionRetry({
      question: 'hazme un sticker de texto que diga hola',
      answer: 'Listo, ahí tienes tu sticker',
      usedTools: false,
      toolNames: names,
    }),
    'write',
  )

  assert.equal(
    needsActionRetry({
      question: 'vota por la opción 2',
      answer: 'Listo, ya voté por la 2',
      usedTools: false,
      toolNames: names,
    }),
    'votar_encuesta',
  )

  // Un reenvio fingido tambien exige la herramienta real.
  assert.equal(
    needsActionRetry({
      question: 'reenvía esto',
      answer: 'Listo, ya lo reenvié',
      usedTools: false,
      toolNames: names,
    }),
    'reenviar_mensaje',
  )

  // Extraer el audio tambien exige la herramienta mp3 si el modelo finge.
  assert.equal(
    needsActionRetry({
      question: 'extrae el audio de este video',
      answer: 'Listo, ahí tienes tu mp3',
      usedTools: false,
      toolNames: names,
    }),
    'mp3',
  )

  // Si de verdad llamo una herramienta, no se reintenta.
  assert.equal(
    needsActionRetry({
      question: 'Crea un qr que diga hola',
      answer: 'Listo, ahí tienes el QR',
      usedTools: true,
      toolNames: names,
    }),
    null,
  )

  // Si no afirmo que lo hice, no se fuerza nada.
  assert.equal(
    needsActionRetry({
      question: 'Crea un qr que diga hola',
      answer: '¿Qué texto quieres en el QR?',
      usedTools: false,
      toolNames: names,
    }),
    null,
  )

  // Un pedido que no corresponde a ninguna herramienta no fuerza otra.
  assert.equal(
    needsActionRetry({
      question: 'hazme un resumen del chat',
      answer: 'Listo, ahí tienes el resumen',
      usedTools: false,
      toolNames: names,
    }),
    null,
  )
})
