import { test } from 'node:test'
import assert from 'node:assert/strict'
import config from '../config.js'
import {
  setCurrentSocket,
  socketIsOpen,
  waitForOpenSocket,
} from '../utils/connection.js'
import { sendTracked } from '../utils/outgoing.js'

const openSocket = (sendMessage) => ({
  ws: { isOpen: true, isClosed: false },
  sendMessage,
})

test('socketIsOpen acepta un socket falso sin ws', () => {
  assert.equal(socketIsOpen({ sendMessage() {} }), true)
})

test('socketIsOpen respeta el estado del websocket', () => {
  assert.equal(socketIsOpen({ ws: { isOpen: false, isClosed: false } }), false)
  assert.equal(socketIsOpen({ ws: { isOpen: true, isClosed: true } }), false)
  assert.equal(socketIsOpen({ ws: { isOpen: true, isClosed: false } }), true)
  assert.equal(socketIsOpen(null), false)
})

test('waitForOpenSocket espera a que la conexión vuelva', async () => {
  setCurrentSocket(null)

  const pending = waitForOpenSocket({ timeoutMs: 1000, pollMs: 5 })
  setTimeout(() => setCurrentSocket(openSocket(async () => ({}))), 20)

  const sock = await pending
  assert.ok(sock, 'debe devolver el socket reconectado')
  setCurrentSocket(null)
})

test('waitForOpenSocket falla con SOCKET_CLOSED al vencer', async () => {
  setCurrentSocket(null)

  await assert.rejects(waitForOpenSocket({ timeoutMs: 30, pollMs: 5 }), {
    code: 'SOCKET_CLOSED',
  })
})

test('sendTracked espera la reconexión y envía por el socket nuevo', async () => {
  const previousWait = config.connection?.waitForReconnectMs
  if (config.connection) config.connection.waitForReconnectMs = 1000
  setCurrentSocket(null)

  const sent = []
  const oldSock = {
    ws: { isOpen: false, isClosed: true },
    sendMessage: async () => {
      throw new Error('no debería usarse el socket viejo')
    },
  }
  const newSock = openSocket(async (jid, content) => {
    sent.push(content)
    return { key: { id: 'sent-1' } }
  })

  try {
    const pending = sendTracked(oldSock, '123@s.whatsapp.net', { text: 'hola' })
    setTimeout(() => setCurrentSocket(newSock), 20)

    const result = await pending
    assert.equal(result.key.id, 'sent-1')
    assert.equal(sent.length, 1)
  } finally {
    setCurrentSocket(null)
    if (config.connection) config.connection.waitForReconnectMs = previousWait
  }
})
