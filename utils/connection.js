import config from '../config.js'

// Estado de la conexión que index.js mantiene al día. Los comandos lo consultan
// antes de enviar para no fallar con "Connection Closed" mientras Baileys
// reconecta. En las pruebas no hay index.js: sin socket registrado se sigue
// usando el socket falso que recibe cada comando.

let current = null

export function setCurrentSocket(sock) {
  current = sock || null
}

export function getCurrentSocket() {
  return current
}

export function socketIsOpen(sock = current) {
  if (!sock) return false

  const ws = sock.ws
  // Sin `ws` (socket falso de pruebas) no hay forma de saberlo: no bloquees.
  if (!ws || typeof ws.isOpen !== 'boolean') return true

  return ws.isOpen === true && !ws.isClosed
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Espera (sondeando) a que exista un socket abierto. Si WhatsApp no vuelve a
// tiempo, lanza SOCKET_CLOSED para que el comando lo registre sin reintentar
// un envío imposible.
export async function waitForOpenSocket({ timeoutMs, pollMs = 500 } = {}) {
  const limit = Math.max(0, Number(timeoutMs) || config.connection?.waitForReconnectMs || 60000)
  const deadline = Date.now() + limit

  while (Date.now() < deadline) {
    if (socketIsOpen()) return current
    await wait(pollMs)
  }

  const error = new Error('La conexión de WhatsApp sigue cerrada')
  error.code = 'SOCKET_CLOSED'
  throw error
}
