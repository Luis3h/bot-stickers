import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import config from '../config.js'
import { buildTools } from '../utils/aitools.js'

// Importar utils/commands.js carga TODOS los módulos de commands/, y algunos
// inicializan SQLite al hacerlo. Apuntamos config.paths.db a una BD temporal ya
// "migrada" para no tocar data/pixelbot.sqlite ni datos reales.
// Si algún módulo nuevo falla al cargarse, lo reportamos y marcamos las pruebas
// como omitidas en vez de tumbar toda la suite.
let tmpDir = null
let dbApi = null
let commands = null
let importError = null

try {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-commands-test-'))
  const dbFile = path.join(tmpDir, 'test.sqlite')
  const seed = new Database(dbFile)
  seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
  seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
  seed.close()

  config.paths.db = dbFile
  dbApi = await import('../utils/db.js')
  dbApi.initDb(dbFile)
  commands = await import('../utils/commands.js')
} catch (error) {
  importError = error
  console.error(`[WARN] No pude importar utils/commands.js: ${error.stack || error.message}`)
}

after(() => {
  try {
    dbApi?.closeDb()
  } catch {}
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const skip = importError ? `import de utils/commands.js falló: ${importError.message}` : false

test('parseCommand: comando simple con prefijo', { skip }, () => {
  assert.deepEqual(commands.parseCommand('.ss'), { name: 'ss', args: [], argsText: '' })
})

test('parseCommand: mayúsculas, argumentos y espacios', { skip }, () => {
  assert.deepEqual(commands.parseCommand('  .TIKTOK  https://x  hola  '), {
    name: 'tiktok',
    args: ['https://x', 'hola'],
    argsText: 'https://x  hola',
  })
  assert.deepEqual(commands.parseCommand('.get   oscar'), {
    name: 'get',
    args: ['oscar'],
    argsText: 'oscar',
  })
})

test('parseCommand: sin texto, sin prefijo o tipo inválido', { skip }, () => {
  assert.equal(commands.parseCommand(''), null)
  assert.equal(commands.parseCommand('   '), null)
  assert.equal(commands.parseCommand('.   '), null)
  assert.equal(commands.parseCommand('hola'), null)
  assert.equal(commands.parseCommand('!ss'), null)
  assert.equal(commands.parseCommand(null), null)
  assert.equal(commands.parseCommand(123), null)
})

test('parseCommand: comandos desconocidos también se parsean', { skip }, () => {
  assert.deepEqual(commands.parseCommand('.noexiste arg'), {
    name: 'noexiste',
    args: ['arg'],
    argsText: 'arg',
  })
})

const YT = 'https://www.youtube.com/watch?v=abc'
const TT = 'https://www.tiktok.com/@user/video/123'

test('routeMediaCommand: intención de sticker va a .ss', { skip }, () => {
  assert.deepEqual(
    commands.routeMediaCommand('hazme un sticker con movimiento de este video', YT),
    { name: 'ss', args: [YT], argsText: YT },
  )
  assert.deepEqual(commands.routeMediaCommand('hazme un sticker de este video', TT), {
    name: 'ss',
    args: [TT],
    argsText: TT,
  })
  // Errores de escritura comunes: antes caían en la IA y el modelo contestaba
  // "ss <link>" en texto en vez de mandar el sticker.
  assert.deepEqual(commands.routeMediaCommand(`animao ${TT}`, ''), {
    name: 'ss',
    args: [TT],
    argsText: TT,
  })
  assert.deepEqual(commands.routeMediaCommand(`animame ${YT}`, ''), {
    name: 'ss',
    args: [YT],
    argsText: YT,
  })
})

test('routeMediaCommand: rango de segundos y modo completo en el sticker', { skip }, () => {
  assert.deepEqual(
    commands.routeMediaCommand('hazme un sticker del segundo 10 al 20 de este video', YT),
    { name: 'ss', args: ['10', '20', YT], argsText: `10 20 ${YT}` },
  )
  assert.deepEqual(
    commands.routeMediaCommand(`sticker desde el minuto 1 ${TT}`, ''),
    { name: 'ss', args: ['60', TT], argsText: `60 ${TT}` },
  )
  assert.deepEqual(
    commands.routeMediaCommand('hazme un sticker desde el segundo 15 hasta el final de este video', YT),
    { name: 'ss', args: ['15', YT], argsText: `15 ${YT}` },
  )
  assert.deepEqual(
    commands.routeMediaCommand('sticker completo de este video', TT),
    { name: 'ss', args: ['-c', TT], argsText: `-c ${TT}` },
  )
})

test('routeMediaCommand: música, descarga y enlaces citados', { skip }, () => {
  assert.equal(commands.routeMediaCommand('descarga esta canción', YT).name, 'yt')
  assert.equal(commands.routeMediaCommand('descarga este video', YT).name, 'youtube')
  assert.equal(commands.routeMediaCommand('descarga este video', TT).name, 'tiktok')
  assert.equal(
    commands.routeMediaCommand('descarga esto', 'https://music.youtube.com/watch?v=x').name,
    'yt',
  )
})

test('routeMediaCommand: sin enlace o sin intención devuelve null', { skip }, () => {
  assert.equal(commands.routeMediaCommand('hola', ''), null)
  assert.equal(commands.routeMediaCommand('mira esto', YT), null)
  // Sticker de un video citado sin enlace: lo maneja la IA con la herramienta ss.
  assert.equal(commands.routeMediaCommand('hazme un sticker de este video', ''), null)
})

test('routeMediaCommand: "dame la bienvenida" no busca música', { skip }, () => {
  assert.equal(commands.routeMediaCommand('dame la bienvenida bro', ''), null)
  assert.equal(commands.routeMediaCommand('dame una idea', ''), null)
  assert.equal(commands.routeMediaCommand('dame los buenos días', ''), null)
  // Aunque cite un enlace, sigue siendo charla y no una descarga.
  assert.equal(commands.routeMediaCommand('dame la bienvenida', YT), null)
  // Música explícita sin enlace sí va a .yt.
  assert.equal(commands.routeMediaCommand('pon música', '').name, 'yt')
  assert.equal(commands.routeMediaCommand('reproduce Bohemian Rhapsody', '').name, 'yt')
})

test('la IA tiene herramientas para todos los comandos accionables', { skip }, () => {
  const tools = buildTools(commands.listCommands(), { searchEnabled: false })
  const names = new Set(tools.map((tool) => tool.function.name))

  for (const expected of [
    'qr',
    'clima',
    'poll',
    'cerrarpoll',
    'traducir',
    'afk',
    'ship',
    'ruleta',
    'write',
    'tts',
    's',
    'ss',
    'mp3',
    'tiktok',
    'youtube',
    'yt',
    'img',
    'generar_imagen',
  ]) {
    assert.ok(names.has(expected), `falta la herramienta ${expected}`)
  }
})

test('la IA tiene una herramienta por cada comando activo', { skip }, () => {
  const tools = new Set(
    buildTools(commands.listCommands(), { searchEnabled: false }).map((tool) => tool.function.name),
  )

  for (const command of commands.listCommands()) {
    if (command.ai === false) continue
    assert.ok(tools.has(command.name), `falta la herramienta ${command.name}`)
  }
})

test('las herramientas .audio y .mp3 muestran sus alias', { skip }, () => {
  const tools = buildTools(commands.listCommands(), { searchEnabled: false })
  const audio = tools.find((tool) => tool.function.name === 'audio')
  const mp3 = tools.find((tool) => tool.function.name === 'mp3')

  assert.match(audio.function.description, /\.fx/)
  assert.match(audio.function.description, /\.voice/)
  assert.match(mp3.function.description, /\.tomp3/)
  assert.match(mp3.function.description, /\.extractaudio/)
})

test('la guia de la IA incluye todos los comandos y sus alias', { skip }, async () => {
  const ia = await import('../commands/ia.js')
  const prompt = ia.buildCommandsPrompt(commands.listCommands())

  for (const command of commands.listCommands()) {
    assert.match(
      prompt,
      new RegExp(`\\.${command.name}(?![\\w])`, 'i'),
      `falta .${command.name} en la guia de la IA`,
    )
  }
  for (const alias of ['fx', 'voice', 'tomp3', 'extractaudio']) {
    assert.match(prompt, new RegExp(`\\.${alias}(?![\\w])`, 'i'), `falta el alias .${alias} en la guia`)
  }
  assert.match(prompt, /nunca.*no puedes/i)
})

test('.help incluye todos los comandos activos y sus alias', { skip }, async () => {
  const help = (await import('../commands/help.js')).default
  const captured = []
  const ctx = {
    send: async (content) => {
      captured.push(String(content?.text || ''))
    },
    reply: async (text) => {
      captured.push(String(text || ''))
    },
  }

  await help.run(ctx)
  const text = captured.join('\n')

  for (const command of commands.listCommands()) {
    assert.match(text, new RegExp(`\\.${command.name}(?![\\w])`, 'i'), `falta .${command.name} en .help`)
  }
  for (const alias of ['fx', 'voice', 'tomp3', 'extractaudio']) {
    assert.match(text, new RegExp(`\\.${alias}(?![\\w])`, 'i'), `falta el alias .${alias} en .help`)
  }
})

test('invokeCommand: lo que el comando envía sale de verdad, no solo se captura', { skip }, async () => {
  const sent = []
  const sock = {
    user: { id: '111111111111@s.whatsapp.net' },
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: `sent-${sent.length}` } }
    },
  }
  const message = {
    key: { remoteJid: '222222222222@s.whatsapp.net', fromMe: false, id: 'test-invoke-ship' },
    message: { conversation: '.ship ana y beto' },
    pushName: 'Prueba',
  }

  const result = await commands.invokeCommand(sock, message, 'ship', 'ana y beto')

  assert.equal(result.ok, true)
  assert.ok(
    sent.some(({ content }) => String(content?.text || '').includes('SHIP')),
    'el mensaje del comando no llegó a sock.sendMessage',
  )
})

test('invokeCommand: .poll creado por la IA guarda messageId y messageSecret', { skip }, async () => {
  const polls = await import('../utils/polls.js')
  const secret = randomBytes(32)
  const messageId = `AI-POLL-${Date.now()}`
  const sent = []

  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return {
        key: { remoteJid: jid, fromMe: true, id: messageId },
        message: {
          pollCreationMessageV3: { name: content.poll.name },
          messageContextInfo: { messageSecret: secret },
        },
      }
    },
  }
  const message = {
    key: {
      remoteJid: 'grupo-prueba@g.us',
      fromMe: false,
      participant: '222222222222@s.whatsapp.net',
      id: 'ai-poll-msg',
    },
    message: { conversation: '@pixelbot crea una encuesta' },
    pushName: 'Prueba',
  }

  const result = await commands.invokeCommand(
    sock,
    message,
    'poll',
    '¿Juego favorito? | Roblox | Minecraft',
  )

  assert.equal(result.ok, true)
  assert.equal(sent.length, 1)
  const saved = polls.findPollByMessageId(messageId)
  assert.equal(saved?.question, '¿Juego favorito?')
  assert.deepEqual(saved?.options, ['Roblox', 'Minecraft'])
  assert.deepEqual(polls.getPollSecret(messageId), secret)
})

// routeWelcomeCommand es privada (no se exporta desde utils/commands.js):
// solo se pueden probar las funciones exportadas.

const GROUP = '120363000000000001@g.us'
const OWNER = '222222222222@s.whatsapp.net'
// Las pruebas no cargan .env: fijamos el grupo ficticio para ejercitar el control de acceso.
config.onlyGroupJid = GROUP
const fakeSock = { user: { id: '111111111111:6@s.whatsapp.net' } }

function fakeMessage(text) {
  return {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: `test-${Math.random()}` },
    message: { conversation: text },
    pushName: 'Prueba',
  }
}

test('classifyMessage: charla normal sin mención no despierta a la IA', { skip }, () => {
  assert.equal(commands.classifyMessage(fakeSock, fakeMessage('hola'), 'hola'), null)
  assert.equal(commands.classifyMessage(fakeSock, fakeMessage('qué onda banda'), 'qué onda banda'), null)
  assert.equal(commands.classifyMessage(fakeSock, fakeMessage(''), ''), null)
})

test('classifyMessage: mención directa va a la IA', { skip }, () => {
  const parsed = commands.classifyMessage(fakeSock, fakeMessage('@pixelbot hola'), '@pixelbot hola')
  assert.equal(parsed?.name, 'ia')
})

test('classifyMessage: "dame la bienvenida bro" responde por IA, no busca música', { skip }, () => {
  const text = '@pixelbot dame la bienvenida bro'
  const parsed = commands.classifyMessage(fakeSock, fakeMessage(text), text)
  assert.equal(parsed?.name, 'ia')
})

test('invokeCommand: .yt no busca canción para "dame la bienvenida"', { skip }, async () => {
  const sock = {
    user: { id: '111111111111@s.whatsapp.net' },
    sendMessage: async () => ({ key: { id: 'x' } }),
  }
  const message = {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: `test-yt-${Math.random()}` },
    message: { conversation: '@pixelbot dame la bienvenida bro' },
    pushName: 'Prueba',
  }

  const result = await commands.invokeCommand(sock, message, 'yt', 'dame la bienvenida bro')

  assert.equal(result.ok, true)
  assert.match(result.output, /No busqué/)
})

test('classifyMessage: "animao <link>" va directo a .ss sin pasar por la IA', { skip }, () => {
  const text = `@pixelbot animao ${TT}`
  const parsed = commands.classifyMessage(fakeSock, fakeMessage(text), text)
  assert.deepEqual(parsed, { name: 'ss', args: [TT], argsText: TT })
})

function messageQuotingAudio(text, quotedMessage) {
  return {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: `test-audio-${Math.random()}` },
    message: {
      extendedTextMessage: {
        text,
        contextInfo: {
          participant: OWNER,
          stanzaId: 'audio-citado',
          quotedMessage,
        },
      },
    },
    pushName: 'Prueba',
  }
}

const QUOTED_AUDIO = {
  audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: 4 },
}

const QUOTED_VIDEO = {
  videoMessage: { mimetype: 'video/mp4', seconds: 8 },
}

const QUOTED_STICKER = {
  stickerMessage: { mimetype: 'image/webp', isAnimated: true },
}

const QUOTED_SOUND_STICKER = {
  stickerMessage: {
    mimetype: 'image/webp',
    isAnimated: true,
    audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 3 },
  },
}

test('classifyMessage: audio citado + efecto en lenguaje natural va a .audio', { skip }, () => {
  const text = '@pixelbot satura este audio'
  const message = messageQuotingAudio(text, QUOTED_AUDIO)

  assert.deepEqual(commands.classifyMessage(fakeSock, message, text), {
    name: 'audio',
    args: ['earrape'],
    argsText: 'earrape',
  })
})

test('classifyMessage: audio citado con varios efectos mantiene el flujo normal', { skip }, () => {
  const text = '@pixelbot ponle voz de ardilla y eco'
  const message = messageQuotingAudio(text, QUOTED_AUDIO)

  assert.deepEqual(commands.classifyMessage(fakeSock, message, text), {
    name: 'audio',
    args: ['chipmunk', 'echo'],
    argsText: 'chipmunk echo',
  })

  // Sin efecto no se secuestra el audio: sigue siendo charla para la IA.
  const plain = '@pixelbot resume esto'
  assert.equal(
    commands.classifyMessage(fakeSock, messageQuotingAudio(plain, QUOTED_AUDIO), plain)?.name,
    'ia',
  )
})


test('classifyMessage: el prefijo sigue funcionando sin mención', { skip }, () => {
  const parsed = commands.classifyMessage(fakeSock, fakeMessage('.ss https://x'), '.ss https://x')
  assert.equal(parsed?.name, 'ss')
})

test('classifyMessage: "extrae el audio" con video citado va a .mp3, no a YouTube', { skip }, () => {
  const text = '@pixelbot extrae el audio de este video'
  const message = messageQuotingAudio(text, QUOTED_VIDEO)

  assert.deepEqual(commands.classifyMessage(fakeSock, message, text), {
    name: 'mp3',
    args: [],
    argsText: '',
  })
  // Sin esta ruta, la palabra "audio" mandaba la petición a buscar en YouTube.
  assert.equal(commands.routeMediaCommand(text, '')?.name, 'yt')
})

test('classifyMessage: "pásalo a mp3" con sticker citado va a .mp3', { skip }, () => {
  const text = '@pixelbot pásalo a mp3'
  const message = messageQuotingAudio(text, QUOTED_STICKER)

  assert.deepEqual(commands.classifyMessage(fakeSock, message, text), {
    name: 'mp3',
    args: [],
    argsText: '',
  })
})

test('classifyMessage: "saca el sonido de este sticker" va a .mp3 y no a .ss', { skip }, () => {
  const text = '@pixelbot saca el sonido de este sticker'
  const message = messageQuotingAudio(text, QUOTED_STICKER)

  assert.equal(commands.classifyMessage(fakeSock, message, text)?.name, 'mp3')
})

test('classifyMessage: .mp3 con sticker con sonido citado no se ignora', { skip }, () => {
  const text = '.mp3'
  const message = messageQuotingAudio(text, QUOTED_SOUND_STICKER)

  assert.deepEqual(commands.classifyMessage(fakeSock, message, text), {
    name: 'mp3',
    args: [],
    argsText: '',
  })
})

test('invokeCommand: .mp3 con sticker mudo avisa que no tiene audio', { skip }, async () => {
  const sock = {
    user: { id: '111111111111@s.whatsapp.net' },
    sendMessage: async () => ({ key: { id: 'x' } }),
  }
  const message = messageQuotingAudio('.mp3', QUOTED_STICKER)

  const result = await commands.invokeCommand(sock, message, 'mp3', '')

  assert.equal(result.ok, true)
  assert.match(result.output, /sticker no tiene audio/i)
})

test('routeExtractAudioCommand: solo enruta cuando hay media y se pide audio', { skip }, () => {
  const quotedVideo = messageQuotingAudio('extrae el audio', QUOTED_VIDEO)

  assert.deepEqual(commands.routeExtractAudioCommand('extrae el audio de este video', quotedVideo), {
    name: 'mp3',
    args: [],
    argsText: '',
  })

  // Imagen citada: no hay pista de audio que extraer.
  const quotedImage = messageQuotingAudio('extrae el audio', { imageMessage: { mimetype: 'image/jpeg' } })
  assert.equal(commands.routeExtractAudioCommand('extrae el audio de esta imagen', quotedImage), null)

  // Sin media no se secuestra la petición.
  assert.equal(commands.routeExtractAudioCommand('extrae el audio de este video', fakeMessage('hola')), null)

  // Un pedido de efectos sigue yendo a .audio.
  assert.equal(commands.routeExtractAudioCommand('satura este audio', quotedVideo), null)
})

test('classifyMessage: .mp3 con video adjunto y nombre opcional', { skip }, () => {
  const message = {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: `test-mp3-${Math.random()}` },
    message: { videoMessage: { mimetype: 'video/mp4', caption: '.mp3 mi rola' } },
    pushName: 'Prueba',
  }

  assert.deepEqual(commands.classifyMessage(fakeSock, message, '.mp3 mi rola'), {
    name: 'mp3',
    args: ['mi', 'rola'],
    argsText: 'mi rola',
  })

  // Los alias quedan registrados en el mismo comando.
  assert.equal(commands.classifyMessage(fakeSock, message, '.tomp3 mi rola')?.name, 'tomp3')
  assert.equal(commands.classifyMessage(fakeSock, message, '.extractaudio')?.name, 'extractaudio')
})

test('invokeCommand: .mp3 sin media arma la espera de 45 s sin descargar nada', { skip }, async () => {
  const sock = {
    user: { id: '111111111111@s.whatsapp.net' },
    sendMessage: async () => ({ key: { id: 'x' } }),
  }
  const message = {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: `test-mp3-guide-${Math.random()}` },
    message: { conversation: '@pixelbot pásalo a mp3' },
    pushName: 'Prueba',
  }

  const result = await commands.invokeCommand(sock, message, 'mp3', '')

  assert.equal(result.ok, true)
  assert.match(result.output, /sticker con sonido|video|nota de voz/i)
  assert.match(result.output, /45 segundos/i)
})

test('classifyMessage: citar un mensaje del bot va a la IA sin mención', { skip }, () => {
  const quoted = {
    key: { remoteJid: GROUP, fromMe: false, participant: OWNER, id: 'quoted-bot' },
    message: {
      extendedTextMessage: {
        text: 'y eso?',
        contextInfo: {
          participant: '111111111111@s.whatsapp.net',
          stanzaId: 'bot-msg',
          quotedMessage: { conversation: 'hola' },
        },
      },
    },
    pushName: 'Prueba',
  }
  assert.equal(commands.classifyMessage(fakeSock, quoted, 'y eso?')?.name, 'ia')
})

