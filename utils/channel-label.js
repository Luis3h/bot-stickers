import config from '../config.js'

const warnedChannels = new WeakSet()

// Comandos cuyos stickers nuevos se pueden etiquetar y copiar al canal.
export const CHANNEL_COMMANDS = ['s', 'ss', 'write', 'tiktok']
const STICKER_COMMANDS = new Set(CHANNEL_COMMANDS)

export function isStickerCommand(name) {
  return STICKER_COMMANDS.has(String(name || '').trim().toLowerCase())
}

// Interruptor general del panel: por defecto todo lo que devuelve el bot lleva
// la etiqueta "Reenviado" + nombre del canal.
export function channelTagAll() {
  return config.channel?.tagAll !== false
}

export function applyChannelTagAll(value) {
  const channel = config.channel || (config.channel = {})
  channel.tagAll = value !== false
  return channel.tagAll
}

function globalChannelOptions(channel) {
  return {
    tag: channel.tagStickers !== false,
    mirror: channel.mirrorStickers !== false,
  }
}

// Por defecto todos los comandos llevan la etiqueta del canal, pero solo los
// comandos de stickers se copian al canal. Los demas (mp3, tts, etc.) se
// etiquetan para promocionar el canal sin publicar su respuesta en el.
function commandDefaults(name, channel) {
  const base = globalChannelOptions(channel)
  if (isStickerCommand(name)) return base
  return { tag: base.tag, mirror: false }
}

function normalizeOptions(raw, fallback) {
  return {
    tag: typeof raw?.tag === 'boolean' ? raw.tag : fallback.tag,
    mirror: typeof raw?.mirror === 'boolean' ? raw.mirror : fallback.mirror,
  }
}

// Opciones efectivas por comando: lo guardado en config.channel.commands
// (SQLite/panel) y, si falta, los defaults del canal.
export function normalizeChannelCommands(input, names = null) {
  const channel = config.channel || {}
  const source = input && typeof input === 'object' ? input : {}
  const list =
    Array.isArray(names) && names.length
      ? names
      : [...new Set([...CHANNEL_COMMANDS, ...Object.keys(source)])]
  const result = {}

  for (const rawName of list) {
    const name = String(rawName || '').trim().toLowerCase()
    if (!name) continue
    result[name] = normalizeOptions(source[name], commandDefaults(name, channel))
  }

  return result
}

export function channelCommandsSnapshot(names = null) {
  return normalizeChannelCommands(config.channel?.commands, names)
}

export function applyChannelCommands(input, names = null) {
  const normalized = normalizeChannelCommands(input, names)
  const channel = config.channel || (config.channel = {})
  channel.commands = normalized
  return normalized
}

// El canal se configura en .env/config.js. Sin un JID de canal valido la
// funcion queda apagada: nunca se manda una respuesta a un grupo por error.
// Si se pasa un comando, se aplican sus opciones del panel.
export function channelSettings(command) {
  const channel = config.channel || {}
  const jid = String(channel.jid || '').trim()
  const enabled = channel.enabled === true && jid.endsWith('@newsletter')

  // Un aviso por configuracion, no uno por mensaje: si esta activo y el JID
  // no sirve, quien lo configuro debe enterarse.
  if (channel.enabled === true && !enabled && !warnedChannels.has(channel)) {
    warnedChannels.add(channel)
    console.log(
      '[WARN] channel.enabled esta activo pero channel.jid no es un canal valido (1203...@newsletter).',
    )
  }

  const base = globalChannelOptions(channel)
  const name = command ? String(command).trim().toLowerCase() : ''
  const options = name
    ? normalizeOptions(channel.commands?.[name], commandDefaults(name, channel))
    : base

  return {
    enabled,
    jid,
    name: String(channel.name || '').trim(),
    tagStickers: options.tag,
    mirrorStickers: options.mirror,
  }
}

// contextInfo que WhatsApp usa para mostrar "Reenviado" y el enlace/boton
// "Ver canal".
// contextInfo que WhatsApp usa para mostrar "Reenviado" y el enlace/boton
// "Ver canal".
export function channelContextInfo(command) {
  const settings = channelSettings(command)
  if (!settings.enabled || !channelTagAll() || !settings.tagStickers) return null

  return {
    // Score bajo: WhatsApp muestra "Reenviado"; con 5 o mas muestra
    // "Reenviado muchas veces".
    forwardingScore: 1,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
      newsletterJid: settings.jid,
      newsletterName: settings.name || 'Canal',
      serverMessageId: 1,
      contentType: 1,
    },
  }
}

export function isTaggableContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return false
  // Reacciones, borrados y reenvios crudos no son mensajes etiquetables.
  if (content.react || content.delete || content.forward) return false
  return true
}

export function withChannelTag(content, command) {
  if (!isTaggableContent(content)) return content
  const contextInfo = channelContextInfo(command)
  if (!contextInfo) return content

  return {
    ...content,
    contextInfo: { ...(content.contextInfo || {}), ...contextInfo },
  }
}

function channelCopy(content) {
  if (!isTaggableContent(content)) return null
  const copy = { ...content }
  delete copy.contextInfo
  delete copy.mentions
  delete copy.mentionAll
  return copy
}

// Copia generica de respuestas al canal (solo para comandos que no son de
// stickers; los stickers tienen su propia copia que conserva el audio). Solo
// se usa si el comando tiene "Copiar al canal" activado en el panel.
export async function mirrorContent(sock, content, command, chatJid) {
  if (isStickerCommand(command)) return null

  const settings = channelSettings(command)
  if (!settings.enabled || !settings.mirrorStickers) return null
  if (chatJid && String(chatJid).trim() === settings.jid) return null

  const copy = channelCopy(content)
  if (!copy) return null

  try {
    return await sock.sendMessage(settings.jid, copy)
  } catch (error) {
    console.log(`[WARN] No pude publicar la respuesta en el canal: ${error.message}`)
    return null
  }
}
