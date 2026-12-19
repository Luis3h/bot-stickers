import './utils/env.js'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import config from './config.js'
import { isMp3MediaMessage, takePendingMp3 } from './commands/mp3.js'
import { canRespond } from './utils/access.js'
import { detectAiTrigger } from './utils/ai.js'
import { handleMessage, invokeCommand } from './utils/commands.js'
import { setCurrentSocket } from './utils/connection.js'
import { closeDb, initDb } from './utils/db.js'
import { checkDependencies } from './utils/deps.js'
import { handleParticipantsUpdate } from './utils/groups.js'
import { loadChannelCommands } from './utils/channel.js'
import { recordActivity, setConnection, startHeartbeat } from './utils/health.js'
import { hasExtractAudioIntent } from './utils/intent.js'
import { installConsoleCapture } from './utils/logbus.js'
import { describeMessage, extractText, getQuotedMessage } from './utils/media.js'
import { getStoredMessage, rememberMediaMessage, rememberMessage } from './utils/message-store.js'
import { sendTracked } from './utils/outgoing.js'
import {
  handlePollUpdateEvent,
  handlePollUpdateMessage,
  handleReactionEvent,
} from './utils/poll-reactions.js'
import { registerProcessHandlers } from './utils/process-handlers.js'
import { logBotAdminStatus } from './utils/roles.js'
import { runBackup } from './scripts/backup.mjs'
import { startScheduler, stopScheduler } from './utils/scheduler.js'
import { patchSoundStickerProto } from './utils/soundsticker.js'
import { recordMessage } from './utils/stats.js'
import { learnFromText } from './utils/style.js'
import { handleAfk } from './utils/afk.js'
import { cleanExpiredTemp, cleanTemp } from './utils/temp.js'
import { startPanel, stopPanel } from './web/server.js'

const logger = pino({ level: config.logLevel })
const qrFile = path.join(config.paths.root, 'qr.png')

for (const dir of [config.paths.auth, config.paths.temp, config.paths.stickers]) {
  fs.mkdirSync(dir, { recursive: true })
}

cleanTemp()
initDb()
loadChannelCommands()

// Baileys no trae los campos de los sound stickers: se parchean encode/decode
// al arrancar para poder leer el audio de un sticker citado (comando .mp3).
patchSoundStickerProto()

if (config.database?.backupOnStart !== false) {
  runBackup().catch((error) => console.log(`[WARN] No pude hacer el backup inicial: ${error.message}`))
}

let reconnectTimer = null
let currentSock = null
let reconnectAttempt = 0

const RECONNECT_BASE_MS = 3000
const RECONNECT_MAX_MS = 60000

// Espera creciente entre reconexiones: 3s, 6s, 12s... hasta 60s. Se reinicia
// cuando la conexion vuelve a abrir.
function nextReconnectDelay() {
  const delay = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempt, RECONNECT_MAX_MS)
  reconnectAttempt += 1
  return delay
}

function scheduleReconnect(delayMs = RECONNECT_BASE_MS) {
  if (reconnectTimer) return

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    start().catch((error) => {
      console.log('[ERROR] No pude reconectar:', error.message)
      scheduleReconnect(nextReconnectDelay())
    })
  }, Math.max(RECONNECT_BASE_MS, Number(delayMs) || RECONNECT_BASE_MS))
}

async function showQr(qr) {
  console.log('')
  console.log('Escanea este QR desde WhatsApp > Dispositivos vinculados > Vincular dispositivo:')
  console.log('')

  try {
    console.log(await QRCode.toString(qr, { type: 'terminal', small: true }))
  } catch (error) {
    console.log('[!] No pude dibujar el QR en la terminal:', error.message)
  }

  try {
    await QRCode.toFile(qrFile, qr, { width: 512, margin: 2 })
    console.log(`Tambien guarde el QR en: ${qrFile}`)
  } catch (error) {
    console.log('[!] No pude guardar qr.png:', error.message)
  }

  console.log('')
}

// Procesa un mensaje de messages.upsert. Vive fuera de start() para poder
// capturar sus errores uno por uno sin tumbar el resto del lote.
async function processIncomingMessage(sock, message) {
  const jid = message.key?.remoteJid
  if (!jid) return
  rememberMessage(message)
  rememberMediaMessage(message)
  if (!canRespond(message)) return

  if (!message.key?.fromMe) {
    recordActivity()
    recordMessage(jid, message.key?.participant || jid, message.pushName || '')
  }

  // .mp3 sin archivo dejo una espera de 45 s: el siguiente media de ese
  // usuario se procesa directo, sin pasar por comandos ni IA.
  const pending = message.key?.fromMe ? null : takePendingMp3(message)
  if (pending && isMp3MediaMessage(message.message)) {
    const args = pending.fileName ? ` ${pending.fileName}` : ''
    handleMessage(sock, message, `${config.prefix}mp3${args}`).catch((error) => {
      console.log('[ERROR] Al procesar el .mp3 pendiente:', error.message)
    })
    return
  }

  // Voto de encuesta nativa: se descifra y se guarda; no es texto de chat.
  // Un voto que no se puede leer no debe frenar los demas mensajes del lote.
  let pollUpdate = false
  try {
    pollUpdate = await handlePollUpdateMessage(sock, message)
  } catch (error) {
    console.log(`[WARN] No pude procesar el voto de la encuesta: ${error.message}`)
  }
  if (pollUpdate) return

  const kind = describeMessage(message.message)

  if (kind === 'otro' || kind === 'sin contenido') return

  const text = extractText(message.message)

  // Aprender estilo automaticamente de los mensajes del chat (sin guardar contenido sensible en DB).
  if (text && !message.key?.fromMe) {
    try {
      learnFromText(text, { name: message.pushName || '' })
    } catch (error) {
      console.log(`[WARN] No pude aprender el estilo: ${error.message}`)
    }
  }

  let afk = { cleared: false, notified: false }
  if (!message.key?.fromMe) {
    try {
      afk = (await handleAfk(sock, message, text)) || afk
    } catch (error) {
      console.log(`[WARN] No pude procesar AFK: ${error.message}`)
    }
  }

  // Si acaba de volver de AFK, no dispares IA/comandos extra por ese mismo mensaje.
  const isCommandLike = /^\s*[./!]/.test(String(text || ''))
  if (afk.cleared && !isCommandLike) return

  // Pedido en lenguaje natural sin archivo citado/adjunto: abre la
  // espera de media ejecutando .mp3, que se encarga de armarla.
  if (
    !pending &&
    !message.key?.fromMe &&
    kind === 'texto' &&
    !isCommandLike &&
    !getQuotedMessage(message.message) &&
    hasExtractAudioIntent(text) &&
    detectAiTrigger(sock, message, text)
  ) {
    handleMessage(sock, message, `${config.prefix}mp3`).catch((error) => {
      console.log('[ERROR] Al preparar el .mp3 pendiente:', error.message)
    })
    return
  }

  handleMessage(sock, message, text).catch((error) => {
    console.log('[ERROR] Al procesar un mensaje:', error.message)
  })
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(config.paths.auth)

  let version
  try {
    ;({ version } = await fetchLatestBaileysVersion())
  } catch (error) {
    console.log('[!] No pude consultar la version de WhatsApp Web; uso la de Baileys.')
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    // Baileys lo usa para recuperar el mensaje original (por ejemplo, el
    // messageSecret al descifrar votos de encuesta o respuestas de eventos).
    getMessage: async (key) => getStoredMessage(key),
  })

  sock.ev.process(async (events) => {
    if (events['connection.update']) {
      try {
        const { connection, lastDisconnect, qr } = events['connection.update']

        if (qr) await showQr(qr)

        if (connection === 'open') {
          setConnection(true)
          reconnectAttempt = 0
          console.log(`[OK] Conectado como ${sock.user?.name || sock.user?.id || 'WhatsApp'}`)
          if (fs.existsSync(qrFile)) fs.rmSync(qrFile, { force: true })

          logBotAdminStatus(sock).catch((error) => {
            console.log('[WARN] No pude revisar si soy admin:', error.message)
          })
        }

        // Un socket viejo que se cierra tarde no debe tumbar la conexion nueva
        // ni programar otra reconexion encima de la que ya existe.
        if (connection === 'close' && sock === currentSock) {
          currentSock = null
          setCurrentSocket(null)
          setConnection(false)
          const statusCode = lastDisconnect?.error?.output?.statusCode

          if (statusCode === DisconnectReason.loggedOut) {
            console.log('[!] La sesion se cerro (logged out).')
            console.log('Borra la carpeta auth/ y ejecuta npm start para vincular de nuevo.')
            process.exit(0)
          }

          const delay = nextReconnectDelay()
          console.log(
            `[!] Conexion cerrada (codigo ${statusCode ?? 'desconocido'}). Reconectando en ${Math.round(delay / 1000)} s...`,
          )
          scheduleReconnect(delay)
        }
      } catch (error) {
        console.log(`[ERROR] Fallo el evento de conexion: ${error.message}`)
      }
    }

    if (events['creds.update']) {
      try {
        await saveCreds()
      } catch (error) {
        console.log(`[WARN] No pude guardar las credenciales: ${error.message}`)
      }
    }

    if (events['group-participants.update']) {
      handleParticipantsUpdate(sock, events['group-participants.update']).catch((error) => {
        console.log('[WARN] No pude mandar la bienvenida:', error.message)
      })
    }

    if (events['message_reaction']) {
      try {
        handleReactionEvent(events['message_reaction'])
      } catch (error) {
        console.log(`[WARN] No pude procesar la reaccion: ${error.message}`)
      }
    }

    if (events['messages.update']) {
      try {
        handlePollUpdateEvent(events['messages.update'])
      } catch (error) {
        console.log(`[WARN] No pude procesar la actualizacion de encuesta: ${error.message}`)
      }
    }

    if (events['messages.upsert']) {
      try {
        const { messages, type } = events['messages.upsert']

        if (type === 'notify' && Array.isArray(messages)) {
          for (const message of messages) {
            try {
              await processIncomingMessage(sock, message)
            } catch (error) {
              console.log(`[ERROR] No pude procesar un mensaje entrante: ${error.message}`)
            }
          }
        }
      } catch (error) {
        console.log(`[ERROR] Fallo el lote de mensajes: ${error.message}`)
      }
    }
  })

  currentSock = sock
  setCurrentSocket(sock)

  return sock
}

// Un error no controlado deja el proceso en estado indefinido: se registra y
// se sale con código != 0 para que el watchdog lo relance. Un rechazo sin
// manejar solo se registra (el bot sigue vivo).
registerProcessHandlers({ shutdownFatal: shutdown })

const terminal = readline.createInterface({ input: process.stdin, output: process.stdout })

const originalLog = console.log

console.log = (...args) => {
  readline.cursorTo(process.stdout, 0)
  readline.clearLine(process.stdout, 0)
  originalLog.apply(console, args)
  terminal.prompt(true)
}

installConsoleCapture()

terminal.on('line', async (line) => {
  const text = line.trim()
  if (!text) return

  if (!currentSock) {
    console.log('[!] No hay conexion todavia.')
    return
  }

  const target = (config.onlyGroupJid || '').trim()
  if (!target) {
    console.log('[!] Define onlyGroupJid en config.js para saber a que chat enviar.')
    return
  }

  try {
    await sendTracked(currentSock, target, { text })
  } catch (error) {
    console.log(`[!] No pude enviar: ${error.message}`)
  }
})

function shutdown(exitCode = 0) {
  clearInterval(tempCleanupTimer)
  try {
    stopPanel()
  } catch {
  }
  try {
    stopScheduler()
  } catch {
  }
  try {
    closeDb()
  } catch {
  }
  cleanTemp()
  process.exit(exitCode)
}

process.once('SIGINT', () => shutdown(0))
process.once('SIGTERM', () => shutdown(0))

console.log('Iniciando bot de stickers...')
checkDependencies()
startHeartbeat()
startScheduler(() => currentSock)
const tempCleanupTimer = setInterval(() => cleanExpiredTemp(), 10 * 60 * 1000)
if (typeof tempCleanupTimer.unref === 'function') tempCleanupTimer.unref()

if (config.panel?.enabled !== false) {
  startPanel({
    getSock: () => currentSock,
    openBrowser: config.panel?.openBrowser !== false,
    sendCommand: async (jid, name, argsText) => {
      if (!currentSock) return { ok: false, output: 'El bot no esta conectado.' }
      const fakeMessage = {
        key: { remoteJid: jid, participant: jid, fromMe: true },
      }
      return invokeCommand(currentSock, fakeMessage, name, argsText)
    },
  })
}

start().catch((error) => {
  console.log('[ERROR] No se pudo iniciar el bot:', error)
  process.exit(1)
})
