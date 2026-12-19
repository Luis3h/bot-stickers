import { mirrorContent, withChannelTag, isStickerCommand } from './channel-label.js'
import { socketIsOpen, waitForOpenSocket } from './connection.js'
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

// Si el socket se cerró, espera la reconexión en vez de fallar al instante.
// El socket viejo no revive: waitForOpenSocket devuelve el que index.js registre.
async function resolveSocket(sock) {
  if (socketIsOpen(sock)) return sock

  console.log('[WARN] El socket de WhatsApp está cerrado; espero la reconexión...')
  return waitForOpenSocket()
}

export async function sendTracked(sock, jid, content, options = {}) {
  const { command, ...sendOptions } = options || {}
  const target = await resolveSocket(sock)
  const tagged = withChannelTag(content, command)
  const message = await target.sendMessage(jid, tagged, sendOptions)
  rememberSent(message)

  // Los comandos de stickers copian al canal con su propio camino (asi el
  // sticker con sonido conserva el audio). El resto solo copia si el panel lo
  // activa para ese comando; por defecto no.
  if (command && !isStickerCommand(command)) {
    void mirrorContent(target, tagged, command, jid)
  }

  return message
}

// Envío central de respuestas: siempre cita el mensaje que pidió la acción.
// Se cita el mensaje del comando (`message`), no el que el usuario citó: si
// alguien hace .s sobre una foto, la respuesta cita el .s y no la foto.
export function responder(sock, message, content, options = {}) {
  const jid = message?.key?.remoteJid
  if (!jid) throw new Error('responder: no sé a qué chat responder.')

  // Un mensaje sin contenido (por ejemplo, el falso mensaje del panel web) no
  // se puede citar: Baileys necesita su `message` para armar el contextInfo.
  const canQuote = Boolean(message.message && Object.keys(message.message).length)

  return sendTracked(sock, jid, content, canQuote ? { ...options, quoted: message } : options)
}
