import { rememberMessage } from './message-store.js'

const TTL = 5 * 60 * 1000

const sent = new Map()

function remember(id) {
  if (!id) return

  const now = Date.now()
  sent.set(id, now)

  for (const [key, timestamp] of sent) {
    if (now - timestamp > TTL) sent.delete(key)
  }
}

export function rememberSent(message) {
  remember(message?.key?.id)
  // getMessage(key) en index.js consulta este store; guardar el mensaje
  // completo permite recuperar su messageContextInfo.messageSecret.
  rememberMessage(message)
}

export function isOwnSent(message) {
  return Boolean(message?.key?.id && sent.has(message.key.id))
}

export async function sendTracked(sock, jid, content, options = {}) {
  const message = await sock.sendMessage(jid, content, options)
  rememberSent(message)
  return message
}
