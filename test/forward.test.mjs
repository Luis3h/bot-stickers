import test from 'node:test'
import assert from 'node:assert/strict'
import { buildForwardMessage, forwardMessage, resolveForwardTarget } from '../utils/forward.js'
import { clearMessageStore, rememberMessage } from '../utils/message-store.js'

const CHAT = 'grupo-prueba@g.us'
const OTHER_CHAT = 'otro-grupo@g.us'

function currentMessage(extra = {}) {
  return {
    key: { remoteJid: CHAT, id: 'actual', participant: 'usuario@s.whatsapp.net' },
    message: { conversation: 'reenvía esto' },
    ...extra,
  }
}

function quotedMessage(quoted, id = 'citado-1') {
  return currentMessage({
    message: {
      extendedTextMessage: {
        text: 'reenvía esto',
        contextInfo: {
          stanzaId: id,
          participant: 'otro@s.whatsapp.net',
          quotedMessage: quoted,
        },
      },
    },
  })
}

test('buildForwardMessage conserva key y contenido de texto', () => {
  const target = buildForwardMessage({
    key: { remoteJid: CHAT, id: 'm1', participant: 'a@s.whatsapp.net', fromMe: false },
    message: { conversation: 'hola' },
  })

  assert.deepEqual(target, {
    key: { remoteJid: CHAT, id: 'm1', participant: 'a@s.whatsapp.net', fromMe: false },
    message: { conversation: 'hola' },
  })
})

test('buildForwardMessage conserva multimedia (imagen, video, sticker, audio)', () => {
  for (const content of [
    { imageMessage: { caption: 'foto', mediaKey: 'k' } },
    { videoMessage: { caption: 'video', mediaKey: 'k' } },
    { stickerMessage: { mediaKey: 'k' } },
    { audioMessage: { mediaKey: 'k', ptt: true } },
  ]) {
    const target = buildForwardMessage({ key: { remoteJid: CHAT, id: 'media' }, message: content })
    assert.ok(target)
    assert.deepEqual(target.message, content)
  }
})

test('buildForwardMessage rechaza mensajes sin id o sin contenido', () => {
  assert.equal(buildForwardMessage(null), null)
  assert.equal(buildForwardMessage({ key: { remoteJid: CHAT }, message: { conversation: 'x' } }), null)
  assert.equal(buildForwardMessage({ key: { id: 'm1' } }), null)
  assert.equal(buildForwardMessage({ key: { id: 'm1' }, message: {} }), null)
})

test('resolveForwardTarget prioriza el mensaje citado', () => {
  clearMessageStore()
  rememberMessage({
    key: { remoteJid: CHAT, id: 'reciente' },
    message: { conversation: 'mensaje reciente' },
  })

  const result = resolveForwardTarget(quotedMessage({ conversation: 'mensaje citado' }))

  assert.equal(result.source, 'citado')
  assert.equal(result.target.key.id, 'citado-1')
  assert.equal(result.target.key.remoteJid, CHAT)
  assert.deepEqual(result.target.message, { conversation: 'mensaje citado' })
})

test('resolveForwardTarget reenvía multimedia citada', () => {
  clearMessageStore()
  const result = resolveForwardTarget(quotedMessage({ imageMessage: { caption: 'foto', mediaKey: 'k' } }))

  assert.equal(result.source, 'citado')
  assert.deepEqual(result.target.message, { imageMessage: { caption: 'foto', mediaKey: 'k' } })
})

test('resolveForwardTarget busca el reciente que coincide, sin salir del chat', () => {
  clearMessageStore()
  rememberMessage({
    key: { remoteJid: CHAT, id: 'm1' },
    message: { conversation: 'hola mundo' },
  })
  rememberMessage({
    key: { remoteJid: CHAT, id: 'm2' },
    message: { imageMessage: { caption: 'una foto' } },
  })
  rememberMessage({
    key: { remoteJid: OTHER_CHAT, id: 'm3' },
    message: { conversation: 'hola en otro chat' },
  })

  const current = currentMessage()

  assert.equal(resolveForwardTarget(current, 'hola').target.key.id, 'm1')
  assert.equal(resolveForwardTarget(current, 'imagen').target.key.id, 'm2')
  assert.equal(resolveForwardTarget(current, '').target.key.id, 'm2')
  assert.equal(resolveForwardTarget(current, 'no existe').target, null)
})

test('resolveForwardTarget ignora el mensaje actual al buscar recientes', () => {
  clearMessageStore()
  rememberMessage({
    key: { remoteJid: CHAT, id: 'anterior' },
    message: { conversation: 'mensaje anterior' },
  })
  rememberMessage(currentMessage())

  const result = resolveForwardTarget(currentMessage())

  assert.equal(result.source, 'reciente')
  assert.equal(result.target.key.id, 'anterior')
})

test('resolveForwardTarget devuelve null si no hay nada reenviable', () => {
  clearMessageStore()
  const result = resolveForwardTarget(currentMessage())

  assert.equal(result.target, null)
  assert.equal(result.source, 'ninguno')
})

test('forwardMessage envía el reenvío nativo por sock.sendMessage', async () => {
  clearMessageStore()
  const sent = []
  const sock = {
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: 'reenviado' } }
    },
  }

  const result = await forwardMessage(sock, CHAT, quotedMessage({ conversation: 'mensaje citado' }))

  assert.equal(result.ok, true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].jid, CHAT)
  assert.equal(sent[0].content.forward.key.id, 'citado-1')
  assert.deepEqual(sent[0].content.forward.message, { conversation: 'mensaje citado' })
})

test('forwardMessage reenvía multimedia reciente cuando no hay cita', async () => {
  clearMessageStore()
  rememberMessage({
    key: { remoteJid: CHAT, id: 'sticker-1' },
    message: { stickerMessage: { mediaKey: 'k' } },
  })

  const sent = []
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, content }) }

  const result = await forwardMessage(sock, CHAT, currentMessage(), 'sticker')

  assert.equal(result.ok, true)
  assert.equal(sent[0].content.forward.key.id, 'sticker-1')
  assert.deepEqual(sent[0].content.forward.message, { stickerMessage: { mediaKey: 'k' } })
})

test('forwardMessage no envía nada si no encuentra el mensaje', async () => {
  clearMessageStore()
  const sent = []
  const sock = { sendMessage: async (...args) => sent.push(args) }

  const result = await forwardMessage(sock, CHAT, currentMessage(), 'no existe')

  assert.equal(result.ok, false)
  assert.equal(sent.length, 0)
})
