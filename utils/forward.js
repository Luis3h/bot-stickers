import { getQuotedMessage } from './media.js'
import { findRecentMessage } from './message-store.js'

// Reconstruye el WAMessage minimo (key + message) que Baileys necesita para
// reenviar de forma nativa: { forward: rawMessage }. El contenido viaja tal
// cual, sin descargarlo otra vez, asi que sirve para texto y multimedia
// (imagen, video, sticker, audio, documento...).
export function buildForwardMessage(rawMessage) {
  const key = rawMessage?.key
  const message = rawMessage?.message
  if (!key?.id || !message) return null
  if (!Object.keys(message).length) return null

  return {
    key: {
      remoteJid: key.remoteJid,
      id: key.id,
      participant: key.participant,
      fromMe: Boolean(key.fromMe),
    },
    message,
  }
}

function quotedTarget(rawMessage) {
  // getQuotedMessage trabaja sobre el contenido del mensaje; el chat sale del
  // mensaje actual (el citado puede venir de otro participante del grupo).
  const quoted = getQuotedMessage(rawMessage?.message)
  if (!quoted?.message || !quoted.key?.id) return null

  return buildForwardMessage({
    key: {
      remoteJid: rawMessage?.key?.remoteJid || quoted.key.remoteJid,
      id: quoted.key.id,
      participant: quoted.key.participant,
      fromMe: false,
    },
    message: quoted.message,
  })
}

// Decide que mensaje reenviar: el citado si lo hay; si no, el mas reciente del
// chat que coincida con la busqueda (o el ultimo mensaje reciente si no hay
// busqueda). Devuelve null cuando no hay nada reenviable.
export function resolveForwardTarget(rawMessage, search = '') {
  const quoted = quotedTarget(rawMessage)
  if (quoted) return { target: quoted, source: 'citado' }

  const recent = findRecentMessage(rawMessage?.key?.remoteJid, search, {
    excludeId: rawMessage?.key?.id,
  })
  const target = recent ? buildForwardMessage(recent) : null
  return { target, source: target ? 'reciente' : 'ninguno' }
}

// Reenvía de verdad con el método nativo de Baileys:
// sock.sendMessage(chatJid, { forward: rawMessage }).
export async function forwardMessage(sock, jid, rawMessage, search = '') {
  let resolved
  try {
    resolved = resolveForwardTarget(rawMessage, search)
  } catch (error) {
    return { ok: false, output: `No pude leer el mensaje a reenviar: ${error.message}` }
  }

  const { target, source } = resolved
  if (!target) {
    return {
      ok: false,
      output:
        'No encontre un mensaje para reenviar. Pide que citen el mensaje o que indiquen parte de su texto.',
    }
  }

  if (typeof sock?.sendMessage !== 'function') {
    return { ok: false, output: 'No puedo reenviar: el socket de WhatsApp no esta disponible.' }
  }

  try {
    await sock.sendMessage(jid, { forward: target })
    return {
      ok: true,
      output:
        source === 'citado'
          ? 'Reenvie el mensaje citado al chat.'
          : `Reenvie el ultimo mensaje reciente${search ? ` que coincide con "${search}"` : ''} al chat.`,
    }
  } catch (error) {
    return { ok: false, output: `No pude reenviar el mensaje: ${error.message}` }
  }
}
