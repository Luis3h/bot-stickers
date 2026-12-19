import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { DisconnectReason } from '@whiskeysockets/baileys'
import config from '../config.js'
import { handlePendingReply } from '../commands/kick.js'
import { canRespond } from './access.js'
import { AiError, detectAiTrigger } from './ai.js'
import { hasMusicIntent, hasMusicRequest, hasStickerIntent, hasExtractAudioIntent, isSmallTalkRequest, audioEffectFlagsFromText } from './intent.js'
import { extractText, getQuotedMessage, resolveExtractableMedia, resolveMedia } from './media.js'
import { getPaused } from './memory.js'
import { checkRateLimit } from './ratelimit.js'
import { responder, sendTracked } from './outgoing.js'
import { handlePcPendingReply } from './pctools.js'
import { recordCommand } from './stats.js'
import { stickerExists } from './storage.js'
import { parseNaturalWindow } from './timewindow.js'

const commandsDir = path.join(config.paths.root, 'commands')

fs.mkdirSync(commandsDir, { recursive: true })

const registry = new Map()

for (const file of fs.readdirSync(commandsDir)) {
  if (!file.endsWith('.js')) continue

  const module = await import(pathToFileURL(path.join(commandsDir, file)).href)
  const command = module.default || module.command

  if (!command?.name || typeof command.run !== 'function') continue

  registry.set(command.name.toLowerCase(), command)
  const aliases = Array.isArray(command.aliases) ? command.aliases : []
  for (const alias of aliases) {
    const key = String(alias || '').trim().toLowerCase()
    if (key) registry.set(key, command)
  }
}

export function parseCommand(text) {
  if (typeof text !== 'string') return null

  const trimmed = text.trim()
  if (!trimmed.startsWith(config.prefix)) return null

  const body = trimmed.slice(config.prefix.length).trim()
  if (!body) return null

  const separator = body.search(/\s/)
  const name = (separator === -1 ? body : body.slice(0, separator)).toLowerCase()
  const argsText = separator === -1 ? '' : body.slice(separator + 1).trim()
  const args = argsText ? argsText.split(/\s+/) : []

  return { name, args, argsText }
}

const WAITING = '⏳'
const DONE = '✅'
const FAILED = '❌'

async function reactTo(sock, message, emoji) {
  try {
    await sendTracked(sock, message.key.remoteJid, {
      react: { text: emoji, key: message.key },
    })
  } catch (error) {
    console.log(`[WARN] No pude reaccionar con ${emoji}: ${error.message}`)
  }
}

function summarizeContent(content) {
  if (!content || typeof content !== 'object') return String(content ?? '')
  if (typeof content.text === 'string') return content.text
  if (content.sticker) return '[sticker enviado]'
  if (content.video) return '[video enviado]'
  if (content.image) return '[imagen enviada]'
  if (content.audio) return '[audio enviado]'
  if (content.document) return '[documento enviado]'
  if (content.poll) return `[encuesta enviada: ${content.poll.name ?? ''}]`
  if (content.react) return `[reaccion ${content.react.text ?? ''}]`
  return '[mensaje enviado]'
}

function buildCtx(sock, message, parsed, { text = '', capture = null, viaAI = false, commandName = parsed.name } = {}) {
  const jid = message.key.remoteJid

  return {
    sock,
    message,
    jid,
    text,
    name: parsed.name,
    channelCommand: commandName,
    args: parsed.args || [],
    argsText: parsed.argsText || '',
    viaAI,
    commands: listCommands(),
    invoke: (name, argsText) => invokeCommand(sock, message, name, argsText),
    reply: async (replyText) => {
      if (capture) {
        capture.push(String(replyText))
        return { key: { id: `captured-reply-${capture.length}` } }
      }
      return responder(sock, message, { text: replyText }, { command: commandName })
    },
    send: async (content, options) => {
      // send() entrega el resultado real del comando (imagen del QR, sticker,
      // audio, encuesta...). Aunque la IA este leyendo la salida, no se puede
      // descartar: solo ctx.reply se captura para no duplicar el texto.
      if (capture) capture.push(summarizeContent(content))
      const sendOptions = options && typeof options === 'object' ? options : {}
      return responder(sock, message, content, { ...sendOptions, command: commandName })
    },
  }
}

export function listCommands() {
  const seen = new Set()

  return [...registry.values()]
    .filter((command) => {
      if (!command?.name || command.name === 'ia') return false
      if (seen.has(command.name)) return false
      seen.add(command.name)
      return true
    })
    .map((command) => ({
      name: command.name,
      aliases: (Array.isArray(command.aliases) ? command.aliases : [])
        .map((alias) => String(alias || '').trim().toLowerCase())
        .filter((alias) => alias && alias !== command.name.toLowerCase()),
      description: command.description || '',
      usage: command.usage || `${config.prefix}${command.name}`,
      ai: command.ai !== false,
    }))
}

// Todos los nombres canonicos del registro, incluido ia, para configurar el
// canal por comando desde el panel.
export function listCommandNames() {
  const names = []
  const seen = new Set()
  for (const command of registry.values()) {
    const name = String(command?.name || '').trim().toLowerCase()
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

// Limite de trabajos simultaneos (global). Los que llegan de mas esperan su turno.
class Semaphore {
  constructor(limit) {
    this.limit = Math.max(1, Number(limit) || 1)
    this.active = 0
    this.waiting = []
  }

  acquire() {
    if (this.active < this.limit) {
      this.active += 1
      return Promise.resolve()
    }

    return new Promise((resolve) => this.waiting.push(resolve))
  }

  release() {
    const next = this.waiting.shift()

    if (next) {
      next()
      return
    }

    this.active = Math.max(0, this.active - 1)
  }
}

const pools = {
  heavy: new Semaphore(config.concurrency?.heavy ?? 3),
  // Dos como minimo: el comando .yt y su prefetch corren en paralelo.
  music: new Semaphore(Math.max(2, config.concurrency?.music ?? 2)),
  light: new Semaphore(config.concurrency?.light ?? 5),
  ai: new Semaphore(config.concurrency?.ai ?? 2),
}

const POOL_BY_COMMAND = {
  tiktok: pools.heavy,
  youtube: pools.music,
  yt: pools.music,
  ss: pools.heavy,
  dl: pools.heavy,
  fotoaudio: pools.heavy,
  audio: pools.music,
  mp3: pools.music,
  tomp3: pools.music,
  extractaudio: pools.music,
  s: pools.light,
  tts: pools.light,
  ia: pools.ai,
}

async function withPool(pool, task) {
  if (!pool) return task()

  await pool.acquire()

  try {
    return await task()
  } finally {
    pool.release()
  }
}

// Tareas pesadas fuera de un comando (por ejemplo, descargar el audio tras confirmar un .yt).
export async function runHeavy(task) {
  return withPool(pools.heavy, task)
}

// Descargas de musica fuera de un comando (confirmacion y prefetch de .yt).
export async function runMusic(task) {
  return withPool(pools.music, task)
}

async function execute(sock, message, parsed, { text = '', react = true, rateChecked = false } = {}) {
  const command = registry.get(parsed.name)
  if (!command) return false

  const jid = message?.key?.remoteJid || 'global'
  const sender = message?.key?.participant || jid

  if (!rateChecked) {
    const rate = checkRateLimit(parsed.name, sender)
    if (!rate.ok) {
      console.log(`[RATE] ${parsed.name} frenado para ${sender} (${rate.scope}, ${Math.round(rate.retryAfterMs)} ms)`)
      if (react) await reactTo(sock, message, FAILED)
      return false
    }
  }

  // Lo que llegó hablando (@pixelbot ...) cuenta como invocación por IA, aunque
  // se haya enrutado directo a un comando sin pasar por el modelo.
  const viaAI = !String(text || '').trim().startsWith(config.prefix)
  const ctx = buildCtx(sock, message, parsed, { text, viaAI, commandName: command.name })

  // La reaccion sale al instante, aunque el comando tenga que esperar un slot.
  // Se guarda la promesa para que ❌/✅ no lleguen antes que ⏳ y lo pisoteen.
  const waitingReaction = react ? reactTo(sock, message, WAITING) : null

  try {
    await withPool(POOL_BY_COMMAND[parsed.name], () => command.run(ctx))
    recordCommand(jid, sender, parsed.name, true)
    if (react) {
      if (waitingReaction) await waitingReaction.catch(() => {})
      void reactTo(sock, message, DONE)
    }
    return true
  } catch (error) {
    console.log(`[ERROR] Fallo el comando .${parsed.name}: ${error.message}`)
    recordCommand(jid, sender, parsed.name, false)

    if (error?.output?.statusCode === DisconnectReason.connectionClosed) {
      console.log('[WARN] El socket de WhatsApp esta cerrado; no respondo.')
      return false
    }

    if (react) {
      if (waitingReaction) await waitingReaction.catch(() => {})
      await reactTo(sock, message, FAILED)
    }

    if (error instanceof AiError) {
      if (error.message) await ctx.reply(error.message).catch(() => {})
      return false
    }

    await ctx.reply(`No pude completar .${parsed.name}. Intenta de nuevo.`)
    return false
  }
}

// La IA tiende a leer "dame un oscar" como "enviame el sticker 'oscar'".
// Estos comandos solo tienen sentido si de verdad se habla de un sticker guardado.
const SAVED_STICKER_COMMANDS = new Set(['get', 'del'])

function savedStickerContext(message, argsText) {
  const userText = extractText(message?.message) || ''
  return hasStickerIntent(userText) || stickerExists(argsText)
}

export async function invokeCommand(sock, message, name, argsText = '') {
  const cleanName = String(name || '').trim().replace(/^[.]/, '').toLowerCase()
  const command = registry.get(cleanName)

  if (!command) return { ok: false, output: `Comando desconocido: .${cleanName}` }
  if (cleanName === 'ia') return { ok: false, output: 'No puedo invocar ese comando desde la IA.' }

  const jid = message?.key?.remoteJid || 'global'
  const sender = message?.key?.participant || jid
  const rate = checkRateLimit(cleanName, sender)
  if (!rate.ok) {
    console.log(`[RATE] .${cleanName} (IA) frenado para ${sender}`)
    return { ok: false, output: `No pude ejecutar .${cleanName}: demasiadas peticiones seguidas. Intenta en unos segundos.` }
  }

  const trimmedArgs = String(argsText || '').trim()

  // La IA tiende a leer "dame un oscar" como "envíame el sticker 'oscar'". Los
  // comandos de stickers guardados solo corren si de verdad se habla de uno:
  // se menciona un sticker o el nombre existe. Si no, se le devuelve la pista
  // al modelo para que responda como charla normal y no mande un error raro.
  if (SAVED_STICKER_COMMANDS.has(cleanName) && !savedStickerContext(message, trimmedArgs)) {
    return {
      ok: false,
      output:
        `No ejecuté .${cleanName}: "${trimmedArgs}" no es un sticker guardado y el mensaje no pide un sticker. ` +
        'Lo mas probable es que el usuario este bromeando o pidiendo otra cosa: responde como charla normal, ' +
        'sin hablar de stickers ni de comandos.',
    }
  }

  const parsed = {
    name: cleanName,
    args: trimmedArgs ? trimmedArgs.split(/\s+/) : [],
    argsText: trimmedArgs,
  }

  const capture = []
  const ctx = buildCtx(sock, message, parsed, {
    text: extractText(message.message) || trimmedArgs,
    capture,
    viaAI: true,
  })

  try {
    await withPool(POOL_BY_COMMAND[cleanName], () => command.run(ctx))
    recordCommand(jid, sender, cleanName, true)
  } catch (error) {
    console.log(`[ERROR] Fallo el comando .${cleanName} (invocado por IA): ${error.message}`)
    recordCommand(jid, sender, cleanName, false)
    return { ok: false, output: `Error ejecutando .${cleanName}: ${error.message}` }
  }

  const output = capture.filter(Boolean).join('\n').slice(0, 1500).trim()
  return { ok: true, output: output || `Listo, .${cleanName} ejecutado.` }
}

const TIKTOK_URL = /https?:\/\/[^\s]*(?:tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)\/[^\s]+/i
const YOUTUBE_URL = /https?:\/\/[^\s]*(?:youtube\.com|youtu\.be|music\.youtube\.com)\/[^\s]+/i
const URL_RE = /https?:\/\/[^\s]+/i
const DOWNLOAD_INTENT =
  /\b(descarg\w*|baja\w*|bajame|p[aá]sa\w*|manda\w*|dame|download\w*|video|reproduc\w*|m[uú]sica|canci[oó]n|audio|mp3|song)\b/i

function firstUrl(text, re) {
  const match = String(text || '').match(re)
  return match ? match[0].replace(/[).,!?;]+$/, '') : null
}

function isMusicUrl(url) {
  try {
    return /^music\.youtube\.com$/i.test(new URL(url).hostname)
  } catch {
    return false
  }
}

// El enrutador de enlaces corre antes que la IA, asi que tambien tiene que
// entender el tramo pedido ("del segundo 10 al 20") y el modo completo (-c).
function stickerArgs(question, url) {
  const parts = []
  const window = parseNaturalWindow(question)

  if (window) {
    const start = Number(window.start)
    const end = Number(window.end)
    if (Number.isFinite(start) && start > 0) parts.push(String(start))
    if (Number.isFinite(end) && end > 0) {
      if (parts.length === 0) parts.push('0')
      parts.push(String(end))
    }
  }

  if (/\b(?:completo|completa|entero|entera|todo\s+el\s+video)\b/i.test(question)) {
    parts.push('-c')
  }

  parts.push(url)
  return parts.join(' ')
}

// Un enlace con intencion de sticker ("hazme un sticker con movimiento de este
// video") no pide descargar el video ni buscar la cancion: pide el sticker animado.
export function routeMediaCommand(question, quotedText) {
  const haystack = `${question}\n${quotedText}`
  const wantsSticker = hasStickerIntent(haystack)

  if (!wantsSticker && !DOWNLOAD_INTENT.test(haystack)) return null

  // "dame la bienvenida" o "dame los buenos dias" no piden media aunque traigan
  // "dame" o citen un enlace: se responden como charla normal.
  if (!wantsSticker && isSmallTalkRequest(question)) return null

  const ownLink = firstUrl(question, URL_RE)
  const quotedLink = firstUrl(quotedText, URL_RE)
  const looseLink = ownLink || quotedLink

  const tiktok =
    firstUrl(question, TIKTOK_URL) ||
    firstUrl(quotedText, TIKTOK_URL) ||
    (looseLink && TIKTOK_URL.test(looseLink) ? looseLink : null)
  if (tiktok) {
    const args = wantsSticker ? stickerArgs(question, tiktok) : tiktok
    return { name: wantsSticker ? 'ss' : 'tiktok', args: args.split(/\s+/), argsText: args }
  }

  const youtube =
    firstUrl(question, YOUTUBE_URL) ||
    firstUrl(quotedText, YOUTUBE_URL) ||
    (looseLink && YOUTUBE_URL.test(looseLink) ? looseLink : null)

  if (!youtube) {
    // Sticker de un video citado/adjunto sin enlace: lo resuelve la IA (herramienta
    // ss) para que pueda entender "del segundo 10 al 20". Antes caia en .yt por la
    // palabra "video" y buscaba una cancion.
    if (wantsSticker) return null

    // La intencion de buscar debe venir del texto propio del usuario: citar la
    // tarjeta de una cancion ("¿Es esta la canción correcta?") no convierte un
    // "sí" en una busqueda de una cancion llamada "si". Sin enlace se exige
    // musica explicita: "dame la bienvenida" no es lo mismo que "dame una canción".
    if (!hasMusicRequest(question)) return null
    return { name: 'yt', args: question ? question.split(/\s+/) : [], argsText: question }
  }

  if (wantsSticker) {
    const args = stickerArgs(question, youtube)
    return { name: 'ss', args: args.split(/\s+/), argsText: args }
  }

  // .yt es YouTube Music: solo cuando piden musica o el enlace es de music.youtube.com.
  if (isMusicUrl(youtube) || hasMusicIntent(haystack)) {
    return { name: 'yt', args: [youtube], argsText: youtube }
  }

  return { name: 'youtube', args: [youtube], argsText: youtube }
}

// "dame/dale/muestra la bienvenida" va directo al comando. Antes la IA lo mandaba
// a kick/add como si "bienvenida" fuera el nombre de alguien del grupo.
function routeWelcomeCommand(question) {
  const value = String(question || '')
    .trim()
    .replace(/[.!?¡¿]+$/g, '')
    .trim()

  // El nombre mostrado del bot puede llevar espacio ("@Pixel bot"). Se retira
  // solo al inicio; no vale cualquier conversación que acabe con "bienvenida".
  const withoutLeadingBot = value.replace(/^@[\w.-]+(?:\s+[\w.-]+)?\s+/, '')
  const match = withoutLeadingBot.match(
    /^(?:(?:dame|dale|da|mu[eé]stra(?:me)?|ver|pon|env[ií]a(?:me)?|manda(?:me)?|ens[eé]ña(?:me)?)\s+)?(?:la\s+|el\s+)?bienvenida(?:\s+(?:a|al|para)\s+(.+))?$/i,
  )
  if (!match) return null

  const target = (match[1] || '').trim()
  return { name: 'bienvenida', args: target ? target.split(/\s+/) : [], argsText: target }
}

function routeAfkCommand(question) {
  const value = String(question || '')
    .trim()
    .replace(/[.!?¡¿]+$/g, '')
    .trim()
  const clean = value.replace(/^@[\w.-]+(?:\s+[\w.-]+)?\s+/, '').trim()
  if (!/\bafk\b/i.test(clean)) return null
  if (/^(?:que\s+es|q\s+es|como|c[oó]mo|para\s+que|para\s+qu[eé])\b/i.test(clean)) return null

  const off = /\b(?:quita(?:me|r)?|saca(?:me|r)?|desactiva(?:me|r)?|apaga|ya\s+volv[ií]|ya\s+regres[eé]|ya\s+vine|volver|off)\b.*\bafk\b/i.test(clean)
    || /^afk\s+(?:off|quitar|apagar)$/i.test(clean)
  if (off) return { name: 'afk', args: ['off'], argsText: 'off' }

  const isIntent =
    /^(?:modo\s+)?afk\b/i.test(clean) ||
    /\b(?:pon(?:me|ga|lo|te)?|activa(?:me)?|mete(?:me)?|deja(?:me)?|marc(?:a|ame)?|pongan?me|p[oó]nganme)\b.*\bafk\b/i.test(clean) ||
    /\b(?:estoy|me\s+voy|voy\s+a\s+estar|me\s+queda?re)\b.*\bafk\b/i.test(clean) ||
    /\bafk\b\s*[:;,.-]?\s*\S+/i.test(clean)

  if (!isIntent) return null

  let reason = clean
    .replace(/^.*?\bafk\b\s*[:;,.-]?\s*/i, '')
    .replace(/^(?:motivo|raz[oó]n|por|porque|por que|pq)\s*[:;,.-]?\s*/i, '')
    .trim()
  reason = reason.replace(/^(?:motivo|raz[oó]n)\s*[:;,.-]?\s*/i, '').trim()
  return { name: 'afk', args: reason ? reason.split(/\s+/) : [], argsText: reason }
}

// Si citan (o adjuntan) un audio o video y piden modificarlo hablando normal
// ("satura este audio", "voz de ardilla y eco"), se traduce el pedido a los
// flags en ingles de .audio. Corre antes del enrutador de enlaces: "satura este
// audio" trae la palabra "audio" y antes podia caer en .yt como si pidiera una
// cancion.
export function routeAudioEffectCommand(question, message) {
  const media = resolveMedia(message?.message)
  if (!media || (media.kind !== 'audio' && media.kind !== 'video')) return null

  // Un pedido de sticker manda: ese flujo tambien puede usar el audio del video.
  if (hasStickerIntent(question)) return null

  const flags = audioEffectFlagsFromText(question)
  if (!flags.length) return null

  return { name: 'audio', args: flags, argsText: flags.join(' ') }
}

// "extrae el audio de este video", "pásalo a mp3", "saca el sonido de este
// sticker": se resuelve antes de routeMediaCommand porque esas frases traen
// "audio"/"mp3" y el enrutador de enlaces las tomaba como busqueda en .yt.
// Solo aplica cuando de verdad hay video/sticker/audio citado o adjunto.
export function routeExtractAudioCommand(question, message) {
  const media = resolveExtractableMedia(message?.message)
  if (!media) return null
  if (media.kind !== 'video' && media.kind !== 'audio' && media.kind !== 'sticker') return null
  if (!hasExtractAudioIntent(question)) return null

  return { name: 'mp3', args: [], argsText: '' }
}

export function classifyMessage(sock, message, text) {
  if (!canRespond(message)) return null

  const parsed = parseCommand(text)
  let commandParsed = parsed

  if (!commandParsed) {
    const trigger = detectAiTrigger(sock, message, text)
    if (trigger) {
      const question = trigger.question || ''
      const inner = parseCommand(question)

      if (inner && registry.has(inner.name)) {
        commandParsed = inner
      } else {
        const welcome = routeWelcomeCommand(question)

        if (welcome && registry.has(welcome.name)) {
          commandParsed = welcome
        } else {
          const afk = routeAfkCommand(question)

          if (afk && registry.has(afk.name)) {
            commandParsed = afk
          } else {
            const audio = routeAudioEffectCommand(question, message)

            if (audio && registry.has(audio.name)) {
              commandParsed = audio
            } else {
              const extract = routeExtractAudioCommand(question, message)

              if (extract && registry.has(extract.name)) {
                commandParsed = extract
              } else {
                const quoted = getQuotedMessage(message.message)
                const quotedText = extractText(quoted?.message || null).trim()
                const routed = routeMediaCommand(question, quotedText)

                if (routed && registry.has(routed.name)) {
                  commandParsed = routed
                } else {
                  commandParsed = { name: 'ia', args: question ? question.split(/\s+/) : [], argsText: question }
                }
              }
            }
          }
        }
      }
    } else {
      // Sin mencion (@pixelbot) ni prefijo de comando no hay respuesta.
      // La charla normal del grupo no debe despertar a la IA: antes esta rama
      // mandaba todo a `ia` y el bot contestaba aunque nadie lo mencionara.
      return null
    }
  }

  if (!registry.has(commandParsed.name)) return null
  return commandParsed
}

const MAX_QUEUE_PER_LANE = 3
const queues = new Map()
const queueDepth = new Map()

export async function handleMessage(sock, message, text) {
  // Kill switch: pausado, solo se escucha .reanuda (lo valida el propio comando).
  if (getPaused()) {
    const parsed = parseCommand(text)
    if (!parsed || parsed.name !== 'reanuda') return
  }

  // Un "sí"/"no" limpio confirma o cancela una acción pendiente sin pasar por la IA.
  // En .yt además se exige @pixelbot o citar la tarjeta para evitar que charla normal active la descarga.
  try {
    if (await handlePendingReply(sock, message, text)) return
  } catch (error) {
    console.log('[WARN] No pude procesar la confirmación de expulsión:', error.message)
  }

  // Confirmación de acciones de PC (editar/escribir) pedidas por la IA. Solo creador.
  try {
    if (await handlePcPendingReply(sock, message, text)) return
  } catch (error) {
    console.log('[WARN] No pude procesar la confirmación de PC:', error.message)
  }

  const commandParsed = classifyMessage(sock, message, text)
  if (!commandParsed) return

  // Fila por persona: en grupos cada uno avanza en paralelo, sin esperar al resto.
  // En privado (sin participant) la fila es el propio chat.
  const chat = message?.key?.remoteJid || 'global'
  const sender = message?.key?.participant || chat
  const lane = `${chat}:${sender}:${commandParsed.name === 'ia' ? 'ia' : 'cmd'}`

  const depth = queueDepth.get(lane) || 0
  if (depth >= MAX_QUEUE_PER_LANE) {
    console.log(`[QUEUE] Tope alcanzado para ${lane} (${depth})`)
    void reactTo(sock, message, FAILED)
    return
  }

  const rate = checkRateLimit(commandParsed.name, sender)
  if (!rate.ok) {
    console.log(`[RATE] ${commandParsed.name} frenado para ${sender} (${rate.scope}, ${Math.round(rate.retryAfterMs)} ms)`)
    void reactTo(sock, message, FAILED)
    return
  }

  const task = () =>
    execute(sock, message, commandParsed, { text, rateChecked: true }).catch((error) => {
      console.log('[ERROR] Al procesar un mensaje:', error.message)
    })

  queueDepth.set(lane, depth + 1)
  const previous = queues.get(lane) || Promise.resolve()
  const current = previous.then(task, task)

  queues.set(lane, current)
  current.finally(() => {
    const left = (queueDepth.get(lane) || 1) - 1
    if (left <= 0) queueDepth.delete(lane)
    else queueDepth.set(lane, left)
    if (queues.get(lane) === current) queues.delete(lane)
  })

  return current
}


