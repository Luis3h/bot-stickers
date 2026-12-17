import { kvGet } from './db.js'
import { sendSoundSticker } from './sound/send.js'
import {
  CHANNEL_COMMANDS,
  applyChannelCommands as applyChannelCommandsBase,
  applyChannelTagAll,
  channelCommandsSnapshot as channelCommandsSnapshotBase,
  channelContextInfo,
  channelSettings,
  channelTagAll,
  isStickerCommand,
  mirrorContent,
  normalizeChannelCommands,
  withChannelTag,
} from './channel-label.js'

export {
  CHANNEL_COMMANDS,
  applyChannelTagAll,
  channelContextInfo,
  channelSettings,
  channelTagAll,
  isStickerCommand,
  mirrorContent,
  normalizeChannelCommands,
  withChannelTag,
}

export function channelCommandsSnapshot(names = null) {
  return channelCommandsSnapshotBase(names)
}

export function applyChannelCommands(input, names = null) {
  return applyChannelCommandsBase(input, names)
}

// Carga lo guardado desde el panel al arrancar. Recibe lectores opcionales para
// poder probarlo sin tocar la base real.
export function loadChannelCommands(
  read = () => kvGet('channelCommands', null),
  names = null,
  readTagAll = () => kvGet('channelTagAll', null),
) {
  try {
    const tagAll = readTagAll()
    if (typeof tagAll === 'boolean') applyChannelTagAll(tagAll)
  } catch (error) {
    console.log(`[WARN] No pude cargar la etiqueta general del canal: ${error.message}`)
  }

  try {
    const saved = read()
    if (saved && typeof saved === 'object') return applyChannelCommands(saved, names)
  } catch (error) {
    console.log(`[WARN] No pude cargar la configuracion del canal: ${error.message}`)
  }

  return channelCommandsSnapshot(names)
}

// Copia el sticker al canal. Es best-effort: un fallo del canal nunca debe
// romper la respuesta que el usuario ya recibio.
export async function mirrorSticker(sock, content, command) {
  const settings = channelSettings(command)
  if (!settings.enabled || !settings.mirrorStickers) return null
  if (!content?.sticker) return null

  // Los stickers con sonido se reenvian completos (sticker + audio) con el
  // mismo camino que usa el chat; si el canal los rechaza, al menos intenta
  // publicar la version visual animada.
  if (content.audio?.length) {
    try {
      return await sendSoundSticker(sock, settings.jid, content)
    } catch (error) {
      console.log(`[WARN] No pude publicar el sticker con sonido en el canal: ${error.message}`)
    }
  }

  const copy = { sticker: content.sticker }
  for (const key of ['isAnimated', 'width', 'height']) {
    if (content[key] !== undefined) copy[key] = content[key]
  }

  try {
    return await sock.sendMessage(settings.jid, copy)
  } catch (error) {
    console.log(`[WARN] No pude publicar el sticker en el canal: ${error.message}`)
    return null
  }
}

// Envia el sticker al chat con la etiqueta del canal y, solo si salio bien,
// dispara la copia al canal sin esperarla.
export async function sendBotSticker(ctx, content, options) {
  const command = ctx?.channelCommand || ctx?.name
  const result = await ctx.send(withChannelTag(content, command), options)
  void mirrorSticker(ctx.sock, content, command)
  return result
}

// Sticker con sonido: agrega la etiqueta del canal y copia el sticker (con su
// audio cuando el canal lo acepta) al canal.
export async function sendBotSoundSticker(ctx, parts, options = {}) {
  const command = ctx?.channelCommand || ctx?.name
  const contextInfo = channelContextInfo(command)
  const result = await sendSoundSticker(ctx.sock, ctx.jid, parts, {
    ...options,
    ...(contextInfo ? { contextInfo } : {}),
    command,
  })
  void mirrorSticker(ctx.sock, parts, command)
  return result
}

