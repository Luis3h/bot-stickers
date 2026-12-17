import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import config from '../config.js'
import {
  CHANNEL_COMMANDS,
  applyChannelCommands,
  applyChannelTagAll,
  channelCommandsSnapshot,
  channelContextInfo,
  channelSettings,
  channelTagAll,
  loadChannelCommands,
  mirrorSticker,
  normalizeChannelCommands,
  sendBotSoundSticker,
  sendBotSticker,
  withChannelTag,
} from '../utils/channel.js'
import { sendTracked } from '../utils/outgoing.js'
import { sendSoundSticker } from '../utils/soundsticker.js'

const original = config.channel
const CHANNEL = '120363000000000001@newsletter'

function setChannel(values = {}) {
  config.channel = {
    enabled: true,
    jid: CHANNEL,
    name: 'PixelBot',
    tagStickers: true,
    mirrorStickers: true,
    ...values,
  }
}

function captureLogs(fn) {
  const originalLog = console.log
  const logs = []

  console.log = (line) => logs.push(String(line))
  try {
    return { result: fn(), logs }
  } finally {
    console.log = originalLog
  }
}

after(() => {
  config.channel = original
})

test('channelSettings apaga el canal sin JID valido', () => {
  setChannel({ jid: '' })
  assert.equal(captureLogs(() => channelSettings()).result.enabled, false)

  setChannel({ jid: 'grupo@g.us' })
  assert.equal(captureLogs(() => channelSettings()).result.enabled, false)

  setChannel()
  assert.deepEqual(channelSettings(), {
    enabled: true,
    jid: CHANNEL,
    name: 'PixelBot',
    tagStickers: true,
    mirrorStickers: true,
  })
})

test('channelSettings avisa una sola vez si el canal esta activo sin JID valido', () => {
  setChannel({ jid: 'grupo@g.us' })

  const first = captureLogs(() => channelSettings())
  const second = captureLogs(() => channelSettings())

  assert.equal(first.logs.filter((line) => line.includes('[WARN]')).length, 1)
  assert.equal(second.logs.filter((line) => line.includes('[WARN]')).length, 0)
})

test('withChannelTag agrega la etiqueta y conserva el contextInfo previo', () => {
  setChannel()
  const tagged = withChannelTag({
    sticker: Buffer.from('webp'),
    contextInfo: { stanzaId: 'cita-1' },
  })

  assert.equal(tagged.contextInfo.stanzaId, 'cita-1')
  assert.equal(tagged.contextInfo.isForwarded, true)
  assert.equal(tagged.contextInfo.forwardingScore, 1)
  assert.deepEqual(tagged.contextInfo.forwardedNewsletterMessageInfo, {
    newsletterJid: CHANNEL,
    newsletterName: 'PixelBot',
    serverMessageId: 1,
    contentType: 1,
  })
})

test('withChannelTag no cambia nada si la etiqueta esta apagada', () => {
  const content = { sticker: Buffer.from('webp') }

  setChannel({ tagStickers: false })
  assert.equal(withChannelTag(content), content)

  setChannel({ enabled: false })
  assert.equal(withChannelTag(content), content)
  assert.equal(channelContextInfo(), null)
})

test('channelTagAll apaga la etiqueta en todas las respuestas y es configurable', () => {
  setChannel({ tagAll: false })
  const content = { text: 'hola' }
  const sticker = { sticker: Buffer.from('webp') }

  assert.equal(channelTagAll(), false)
  assert.equal(channelContextInfo('mp3'), null)
  assert.equal(withChannelTag(content, 'mp3'), content)
  assert.equal(withChannelTag(sticker, 's'), sticker)

  applyChannelTagAll(true)
  assert.equal(channelTagAll(), true)
  assert.ok(channelContextInfo('mp3'))
  assert.ok(channelContextInfo('s'))
})

test('mirrorSticker publica el sticker en el canal sin etiqueta', async () => {
  setChannel()
  const sent = []
  const sock = {
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: 'canal-1' } }
    },
  }

  await mirrorSticker(sock, {
    sticker: Buffer.from('webp'),
    isAnimated: true,
    width: 512,
    height: 512,
    contextInfo: { forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL } },
  })

  assert.equal(sent.length, 1)
  assert.equal(sent[0].jid, CHANNEL)
  assert.equal(sent[0].content.contextInfo, undefined)
  assert.equal(sent[0].content.isAnimated, true)
  assert.equal(sent[0].content.width, 512)
})

test('mirrorSticker manda el sticker con sonido completo al canal', async () => {
  setChannel()
  const relayed = []
  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    waUploadToServer: async () => ({
      mediaUrl: 'https://mmg.whatsapp.net/fake',
      directPath: '/fake',
      handle: 'handle-1',
    }),
    relayMessage: async (jid, message, options) => {
      relayed.push({ jid, message, options })
    },
    sendMessage: async () => {
      throw new Error('no deberia usar sendMessage para stickers con sonido')
    },
  }

  await mirrorSticker(sock, {
    sticker: Buffer.from('webp'),
    audio: Buffer.from('ogg'),
    isAnimated: true,
    width: 512,
    height: 512,
    seconds: 3,
  })

  assert.equal(relayed.length, 1)
  assert.equal(relayed[0].jid, CHANNEL)
  assert.ok(relayed[0].message.stickerMessage)
  assert.ok(relayed[0].message.stickerMessage.audioMessage)
  assert.equal(relayed[0].message.stickerMessage.audioMessage.seconds, 3)
  assert.equal(
    relayed[0].message.stickerMessage.contextInfo?.forwardedNewsletterMessageInfo,
    undefined,
  )
})

test('mirrorSticker no rompe si el canal falla', async () => {
  setChannel()
  const sock = {
    sendMessage: async () => {
      throw new Error('sin conexion')
    },
  }

  assert.equal(await mirrorSticker(sock, { sticker: Buffer.from('webp') }), null)
})

test('sendBotSticker manda al chat con etiqueta y copia al canal', async () => {
  setChannel()
  const calls = []
  const ctx = {
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: 'canal-1' } }
      },
    },
    send: async (content, options) => {
      calls.push({ jid: 'chat', content, options })
      return { key: { id: 'chat-1' } }
    },
  }
  const quoted = { key: { id: 'cita-1' } }

  await sendBotSticker(ctx, { sticker: Buffer.from('webp') }, { quoted })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls[0].jid, 'chat')
  assert.deepEqual(calls[0].options, { quoted })
  assert.ok(calls[0].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[1].jid, CHANNEL)
  assert.equal(calls[1].content.contextInfo, undefined)
})

test('sendBotSticker no copia al canal si el envio al chat falla', async () => {
  setChannel()
  let channelCalls = 0
  const ctx = {
    sock: {
      sendMessage: async () => {
        channelCalls += 1
      },
    },
    send: async () => {
      throw new Error('fallo el chat')
    },
  }

  await assert.rejects(sendBotSticker(ctx, { sticker: Buffer.from('webp') }))
  assert.equal(channelCalls, 0)
})

test('sendSoundSticker agrega contextInfo al sticker sin audio', async () => {
  const sent = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options })
      return { key: { id: 'enviado-1' } }
    },
  }
  const contextInfo = { forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL } }

  await sendSoundSticker(sock, 'grupo@g.us', { sticker: Buffer.from('webp') }, { contextInfo })

  assert.equal(sent[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, CHANNEL)
  assert.equal(sent[0].content.contextInfo.isForwarded, true)
})

test('sendSoundSticker conserva cita y contextInfo en el sticker con audio', async () => {
  const relayed = []
  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    waUploadToServer: async () => ({
      mediaUrl: 'https://mmg.whatsapp.net/fake',
      directPath: '/fake',
    }),
    relayMessage: async (jid, message) => {
      relayed.push({ jid, message })
    },
  }
  const quoted = {
    key: { remoteJid: 'grupo@g.us', id: 'mensaje-1', participant: '222222222222@s.whatsapp.net' },
    message: { conversation: '.ss' },
  }
  const contextInfo = {
    forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL, newsletterName: 'PixelBot' },
  }

  await sendSoundSticker(
    sock,
    'grupo@g.us',
    { sticker: Buffer.from('webp'), audio: Buffer.from('ogg'), seconds: 3 },
    { quoted, contextInfo },
  )

  assert.equal(relayed.length, 1)
  assert.equal(relayed[0].message.stickerMessage.contextInfo.stanzaId, 'mensaje-1')
  assert.equal(
    relayed[0].message.stickerMessage.contextInfo.forwardedNewsletterMessageInfo.newsletterJid,
    CHANNEL,
  )
})

test('sendBotSoundSticker manda al chat con etiqueta y copia al canal', async () => {
  setChannel()
  const calls = []
  const ctx = {
    jid: 'chat@g.us',
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: `enviado-${calls.length}` } }
      },
    },
  }

  await sendBotSoundSticker(ctx, { sticker: Buffer.from('webp') })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls[0].jid, 'chat@g.us')
  assert.ok(calls[0].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[1].jid, CHANNEL)
  assert.equal(calls[1].content.contextInfo, undefined)
})

test('las opciones por comando se aplican solo al comando indicado', () => {
  setChannel({
    commands: {
      s: { tag: false, mirror: false },
      ss: { tag: true, mirror: false },
    },
  })

  assert.equal(channelSettings('s').tagStickers, false)
  assert.equal(channelSettings('s').mirrorStickers, false)
  assert.equal(channelSettings('ss').tagStickers, true)
  assert.equal(channelSettings('ss').mirrorStickers, false)
  assert.equal(channelSettings('write').tagStickers, true)
  assert.equal(channelSettings('write').mirrorStickers, true)
  assert.equal(channelContextInfo('s'), null)
  assert.equal(withChannelTag({ sticker: Buffer.from('webp') }, 's').contextInfo, undefined)
  assert.ok(channelContextInfo('ss'))
})

test('sendBotSticker respeta etiqueta y copia por comando', async () => {
  setChannel({
    commands: {
      write: { tag: false, mirror: false },
      s: { tag: true, mirror: true },
    },
  })
  const calls = []
  const makeCtx = (name) => ({
    name,
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: 'canal-1' } }
      },
    },
    send: async (content) => {
      calls.push({ jid: 'chat', content })
      return { key: { id: 'chat-1' } }
    },
  })

  await sendBotSticker(makeCtx('write'), { sticker: Buffer.from('webp') })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 1)
  assert.equal(calls[0].jid, 'chat')
  assert.equal(calls[0].content.contextInfo, undefined)

  await sendBotSticker(makeCtx('s'), { sticker: Buffer.from('webp') })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 3)
  assert.ok(calls[1].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[2].jid, CHANNEL)
})

test('sendBotSoundSticker respeta las opciones del comando', async () => {
  setChannel({ commands: { tiktok: { tag: false, mirror: false } } })
  const calls = []
  const ctx = {
    name: 'tiktok',
    jid: 'chat@g.us',
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: 'enviado-1' } }
      },
    },
  }

  await sendBotSoundSticker(ctx, { sticker: Buffer.from('webp') })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 1)
  assert.equal(calls[0].jid, 'chat@g.us')
  assert.equal(calls[0].content.contextInfo, undefined)
})

test('normalizeChannelCommands completa comandos y usa los defaults globales', () => {
  setChannel({ tagStickers: true, mirrorStickers: false })

  assert.deepEqual(CHANNEL_COMMANDS, ['s', 'ss', 'write', 'tiktok'])
  assert.deepEqual(normalizeChannelCommands({ s: { mirror: true } }), {
    s: { tag: true, mirror: true },
    ss: { tag: true, mirror: false },
    write: { tag: true, mirror: false },
    tiktok: { tag: true, mirror: false },
  })
  assert.deepEqual(channelCommandsSnapshot(), {
    s: { tag: true, mirror: false },
    ss: { tag: true, mirror: false },
    write: { tag: true, mirror: false },
    tiktok: { tag: true, mirror: false },
  })
})

test('por defecto todos los comandos llevan etiqueta y solo los stickers se copian', () => {
  setChannel()
  const commands = channelCommandsSnapshot(['s', 'ss', 'write', 'tiktok', 'mp3', 'tts'])

  assert.deepEqual(commands.s, { tag: true, mirror: true })
  assert.deepEqual(commands.mp3, { tag: true, mirror: false })
  assert.deepEqual(commands.tts, { tag: true, mirror: false })
  assert.equal(channelSettings('mp3').tagStickers, true)
  assert.equal(channelSettings('mp3').mirrorStickers, false)
})

test('withChannelTag etiqueta texto, audio e imagenes; no reacciones', () => {
  setChannel()
  const audio = withChannelTag({ audio: Buffer.from('ogg'), mimetype: 'audio/ogg' }, 'mp3')
  assert.equal(audio.contextInfo.isForwarded, true)
  assert.equal(audio.contextInfo.forwardingScore, 1)
  assert.equal(audio.contextInfo.forwardedNewsletterMessageInfo.newsletterName, 'PixelBot')

  assert.equal(withChannelTag({ text: 'hola' }, 'tts').contextInfo.isForwarded, true)
  const react = { react: { text: 'ok', key: { id: '1' } } }
  assert.equal(withChannelTag(react, 'mp3'), react)
})

test('sendTracked etiqueta todas las respuestas sin copiarlas al canal por defecto', async () => {
  setChannel()
  const calls = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      calls.push({ jid, content, options })
      return { key: { id: `m-${calls.length}` } }
    },
  }

  await sendTracked(sock, 'chat@g.us', { text: 'hola' }, { command: 'mp3' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 1)
  assert.equal(calls[0].jid, 'chat@g.us')
  assert.equal(calls[0].content.contextInfo.isForwarded, true)
  assert.equal(calls[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, CHANNEL)
  assert.equal(calls[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterName, 'PixelBot')
  assert.equal(calls[0].options.command, undefined)
})

test('sendTracked copia al canal solo si el panel activa copiar para ese comando', async () => {
  setChannel({ commands: { mp3: { tag: true, mirror: true } } })
  const calls = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      calls.push({ jid, content, options })
      return { key: { id: `m-${calls.length}` } }
    },
  }

  await sendTracked(sock, 'chat@g.us', { text: 'audio listo' }, { command: 'mp3' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 2)
  assert.equal(calls[0].jid, 'chat@g.us')
  assert.ok(calls[0].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[1].jid, CHANNEL)
  assert.equal(calls[1].content.text, 'audio listo')
  assert.equal(calls[1].content.contextInfo, undefined)
})

test('sendTracked no etiqueta ni copia reacciones ni mensajes sin comando', async () => {
  setChannel({ commands: { mp3: { tag: true, mirror: true } } })
  const calls = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      calls.push({ jid, content, options })
      return { key: { id: `m-${calls.length}` } }
    },
  }

  await sendTracked(sock, 'chat@g.us', { react: { text: 'ok', key: { id: '1' } } }, { command: 'mp3' })
  await sendTracked(sock, 'chat@g.us', { text: 'aviso' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 2)
  assert.equal(calls[0].content.contextInfo, undefined)
  assert.equal(calls[1].content.contextInfo.isForwarded, true)
})

test('sendTracked no etiqueta nada si el interruptor general esta apagado', async () => {
  setChannel({ tagAll: false })
  const calls = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      calls.push({ jid, content, options })
      return { key: { id: `m-${calls.length}` } }
    },
  }

  await sendTracked(sock, 'chat@g.us', { text: 'hola' }, { command: 'mp3' })
  await sendTracked(sock, 'chat@g.us', { text: 'aviso' })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.length, 2)
  assert.equal(calls[0].content.contextInfo, undefined)
  assert.equal(calls[1].content.contextInfo, undefined)
})

test('applyChannelCommands guarda las opciones y loadChannelCommands las carga', () => {
  setChannel()
  const saved = applyChannelCommands({ write: { mirror: false } })

  assert.equal(saved.write.mirror, false)
  assert.equal(saved.write.tag, true)
  assert.equal(channelSettings('write').mirrorStickers, false)

  setChannel()
  const loaded = loadChannelCommands(() => ({ s: { tag: false, mirror: false } }))

  assert.equal(loaded.s.tag, false)
  assert.equal(loaded.s.mirror, false)
  assert.equal(channelSettings('s').tagStickers, false)
  assert.equal(channelSettings('ss').tagStickers, true)

  setChannel()
  const fallback = loadChannelCommands(
    () => {
      throw new Error('sin base')
    },
    null,
    () => {
      throw new Error('sin etiqueta')
    },
  )

  assert.equal(fallback.s.tag, true)
  assert.equal(channelTagAll(), true)

  setChannel()
  applyChannelTagAll(false)
  loadChannelCommands(() => ({ s: { tag: true, mirror: true } }), null, () => null)
  assert.equal(channelTagAll(), false)
  loadChannelCommands(() => ({ s: { tag: true, mirror: true } }), null, () => true)
  assert.equal(channelTagAll(), true)
  loadChannelCommands(() => ({ s: { tag: true, mirror: true } }), null, () => false)
  assert.equal(channelTagAll(), false)
  assert.equal(channelContextInfo('s'), null)
})

test('config.channel toma jid, nombre y estado desde el entorno', async () => {
  const keys = ['CHANNEL_ENABLED', 'CHANNEL_JID', 'CHANNEL_NAME']
  const saved = {}
  for (const key of keys) {
    saved[key] = process.env[key]
    delete process.env[key]
  }

  try {
    const sinEnv = await import(`../config.js?sin-env=${Date.now()}`)
    assert.deepEqual(sinEnv.default.channel, {
      enabled: false,
      jid: '',
      name: '',
      tagStickers: true,
      mirrorStickers: true,
      tagAll: true,
      commands: {},
    })

    process.env.CHANNEL_ENABLED = 'true'
    process.env.CHANNEL_JID = CHANNEL
    process.env.CHANNEL_NAME = 'Stickers de prueba'
    const conEnv = await import(`../config.js?con-env=${Date.now()}`)
    assert.deepEqual(conEnv.default.channel, {
      enabled: true,
      jid: CHANNEL,
      name: 'Stickers de prueba',
      tagStickers: true,
      mirrorStickers: true,
      tagAll: true,
      commands: {},
    })
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
})
