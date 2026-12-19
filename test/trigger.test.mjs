import test from 'node:test'
import assert from 'node:assert/strict'
import { detectAiTrigger } from '../utils/ai.js'
import { rememberSent } from '../utils/outgoing.js'

const BOT = '111111111111@s.whatsapp.net'
const USER = '222222222222@s.whatsapp.net'
const GROUP = '120363000000000001@g.us'

const sock = { user: { id: BOT } }

function textMessage(text, { participant, stanzaId, quoted = 'hola' } = {}) {
  const message = { conversation: text }
  if (participant || stanzaId) {
    message.extendedTextMessage = {
      text,
      contextInfo: {
        participant,
        stanzaId,
        quotedMessage: { conversation: quoted },
      },
    }
    delete message.conversation
  }
  return {
    key: { remoteJid: GROUP, fromMe: false, participant: USER, id: 'm1' },
    message,
  }
}

test('la mencion @pixelbot sigue disparando la IA', () => {
  const trigger = detectAiTrigger(sock, textMessage('@pixelbot hola'), '@pixelbot hola')
  assert.equal(trigger?.question, 'hola')
  assert.equal(trigger?.viaMention, true)
})

test('la mencion escrita con espacio (@Pixel bot) tambien dispara la IA', () => {
  const trigger = detectAiTrigger(sock, textMessage('@Pixel bot hola'), '@Pixel bot hola')
  assert.equal(trigger?.question, 'hola')
  assert.equal(trigger?.viaMention, true)
})

test('responder citando un mensaje del bot dispara la IA sin mencion', () => {
  const msg = textMessage('y eso?', { participant: BOT, stanzaId: 'abc' })
  const trigger = detectAiTrigger(sock, msg, 'y eso?')
  assert.equal(trigger?.question, 'y eso?')
  assert.equal(trigger?.viaQuote, true)
  assert.equal(trigger?.viaMention, false)
})

test('citar un mensaje de otra persona no dispara la IA', () => {
  const msg = textMessage('y eso?', { participant: USER, stanzaId: 'abc' })
  assert.equal(detectAiTrigger(sock, msg, 'y eso?'), null)
})

test('citar al bot sin texto (sticker suelto) no dispara la IA', () => {
  const msg = textMessage('', { participant: BOT, stanzaId: 'abc' })
  assert.equal(detectAiTrigger(sock, msg, ''), null)
})

test('charla normal sin mencion ni cita no dispara la IA', () => {
  assert.equal(detectAiTrigger(sock, textMessage('hola banda'), 'hola banda'), null)
})

test('respaldo por id: si el mensaje citado lo acaba de enviar el bot', () => {
  rememberSent({ key: { id: 'sent-reciente' } })
  const msg = textMessage('por?', { stanzaId: 'sent-reciente' })
  const trigger = detectAiTrigger(sock, msg, 'por?')
  assert.equal(trigger?.viaQuote, true)
})
