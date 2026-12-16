import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  beginSongRequest,
  finishSongRequest,
  handlePendingReply,
  isSongRequestInFlight,
  setPendingAction,
  takePendingAction,
} from '../commands/kick.js'
import { claimYtDownload, releaseYtDownload } from '../commands/yt.js'

const BOT = { id: '573000000000@s.whatsapp.net' }
const USER = '573111111111@s.whatsapp.net'
const OTHER = '573222222222@s.whatsapp.net'
const GROUP = '120363000000000000@g.us'
const OTHER_GROUP = '120363111111111111@g.us'

function sock() {
  return {
    user: BOT,
    async sendMessage(jid, content) {
      return { key: { id: `sent-${jid}-${Math.random()}`, remoteJid: jid }, content }
    },
  }
}

function message(text, { jid = GROUP, user = USER, id = `msg-${Math.random()}` } = {}) {
  return {
    key: { remoteJid: jid, participant: user, fromMe: false, id },
    message: { conversation: text },
    pushName: 'Tester',
  }
}

function infoFor({ jid = GROUP, user = USER } = {}) {
  return { jid, sender: user }
}

test('un @pixelbot suelto mientras se busca la tarjeta nueva no se procesa otra vez', async () => {
  const info = infoFor()
  const generation = beginSongRequest(info)

  try {
    assert.equal(isSongRequestInFlight(info), true)
    const handled = await handlePendingReply(sock(), message('@pixelbot'), '@pixelbot')
    assert.equal(handled, true, 'la mención debe consumirse sin despertar a la IA')
  } finally {
    finishSongRequest(info, generation)
  }
})

test('la búsqueda vieja no puede pisar la tarjeta nueva aunque termine después', () => {
  const info = infoFor()

  const oldGeneration = beginSongRequest(info)
  const newGeneration = beginSongRequest(info)

  // La búsqueda vieja termina después de que empezó la nueva.
  finishSongRequest(info, oldGeneration)
  assert.equal(isSongRequestInFlight(info), true, 'la nueva sigue en curso')

  const oldTtl = setPendingAction(info, {
    type: 'yt',
    url: 'https://music.youtube.com/watch?v=aaaaaaaaaaa',
    generation: oldGeneration,
    ttlMs: 60000,
  })
  assert.equal(oldTtl, 0, 'la tarjeta vieja se descarta')

  const newTtl = setPendingAction(info, {
    type: 'yt',
    url: 'https://music.youtube.com/watch?v=bbbbbbbbbbb',
    generation: newGeneration,
    ttlMs: 60000,
  })
  assert.ok(newTtl > 0)

  const action = takePendingAction(info)
  assert.equal(action.url, 'https://music.youtube.com/watch?v=bbbbbbbbbbb')

  finishSongRequest(info, newGeneration)
})

test('una tarjeta ya publicada no es reemplazada por la búsqueda vieja que termina tarde', () => {
  const info = infoFor()
  const oldGeneration = beginSongRequest(info)
  const newGeneration = beginSongRequest(info)

  setPendingAction(info, {
    type: 'yt',
    url: 'https://music.youtube.com/watch?v=ccccccccccc',
    generation: newGeneration,
    ttlMs: 60000,
  })
  finishSongRequest(info, newGeneration)

  // Ahora sí termina la vieja: no debe revivir su tarjeta.
  finishSongRequest(info, oldGeneration)
  setPendingAction(info, {
    type: 'yt',
    url: 'https://music.youtube.com/watch?v=ddddddddddd',
    generation: oldGeneration,
    ttlMs: 60000,
  })

  assert.equal(takePendingAction(info).url, 'https://music.youtube.com/watch?v=ccccccccccc')
})

test('el "sí" consume la tarjeta antes de ejecutar la descarga', async () => {
  const info = infoFor()
  const generation = beginSongRequest(info)

  // Tarjeta sin url: la confirmación la consume y executePendingYt solo avisa.
  setPendingAction(info, { type: 'yt', cardId: 'card-1', generation, ttlMs: 60000 })
  finishSongRequest(info, generation)

  const first = await handlePendingReply(sock(), message('@pixelbot sí'), '@pixelbot sí')
  assert.equal(first, true)
  assert.equal(takePendingAction(info), null, 'la tarjeta ya quedó consumida')

  const second = await handlePendingReply(sock(), message('@pixelbot sí'), '@pixelbot sí')
  assert.equal(second, false, 'un segundo "sí" no vuelve a descargar')
})

test('no se descarga dos veces el mismo video para el mismo usuario y chat', () => {
  const videoId = 'abcdefghijk'

  const first = claimYtDownload(GROUP, USER, videoId)
  assert.ok(first)

  assert.equal(claimYtDownload(GROUP, USER, videoId), null, 'mismo usuario y chat: bloqueado')

  const otherUser = claimYtDownload(GROUP, OTHER, videoId)
  const otherChat = claimYtDownload(OTHER_GROUP, USER, videoId)
  assert.ok(otherUser, 'otro usuario del grupo no se ve afectado')
  assert.ok(otherChat, 'otro chat no se ve afectado')

  releaseYtDownload(first)
  const again = claimYtDownload(GROUP, USER, videoId)
  assert.ok(again, 'al terminar la descarga se puede volver a pedir')

  releaseYtDownload(again)
  releaseYtDownload(otherUser)
  releaseYtDownload(otherChat)
})
