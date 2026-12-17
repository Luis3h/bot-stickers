import '../utils/env.js'
import path from 'node:path'
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import config from '../config.js'
import { channelFromMetadata } from './channel-metadata.mjs'
import { updateEnvFile } from './env-file.mjs'

// Consulta el JID y el nombre reales de un canal a partir del codigo de
// invitacion (el de https://whatsapp.com/channel/<codigo>) y, si se pide,
// los guarda en .env. No abre el enlace: usa la sesion de WhatsApp del bot.
//
// Uso: node scripts/channel-info.mjs <codigo> [--write-env]
//
// Deten el bot antes de ejecutarlo: dos conexiones con la misma sesion chocan.

const invite = String(process.argv[2] || '').trim()
const writeEnv = process.argv.includes('--write-env')
const timeoutMs = Number(process.env.CHANNEL_INFO_TIMEOUT_MS || 90000)
const envPath = path.join(config.paths.root, '.env')

if (!invite) {
  console.error('Uso: node scripts/channel-info.mjs <codigo-de-invitacion> [--write-env]')
  process.exit(1)
}

function waitForMetadata(sock) {
  return new Promise((resolve, reject) => {
    const finish = (error, metadata) => {
      clearTimeout(timer)
      sock.ev.off('connection.update', onUpdate)
      if (error) reject(error)
      else resolve(metadata)
    }

    const timer = setTimeout(() => {
      finish(new Error(`WhatsApp no respondio en ${timeoutMs} ms.`))
    }, timeoutMs)

    const onUpdate = ({ connection, lastDisconnect }) => {
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode
        const hint =
          code === DisconnectReason.loggedOut
            ? 'La sesion esta cerrada: vincula el bot de nuevo con npm start.'
            : 'Si el bot esta corriendo, detenlo y vuelve a intentar: dos conexiones con la misma sesion chocan.'
        finish(new Error(`La conexion se cerro antes de responder (codigo ${code ?? 'desconocido'}). ${hint}`))
        return
      }

      if (connection !== 'open') return

      sock.newsletterMetadata('invite', invite).then(
        (metadata) => finish(null, metadata),
        (error) => finish(error),
      )
    }

    sock.ev.on('connection.update', onUpdate)
  })
}

async function main() {
  const { state, saveCreds } = await useMultiFileAuthState(config.paths.auth)

  let version
  try {
    ;({ version } = await fetchLatestBaileysVersion())
  } catch {
    // Sin red para consultar la version: Baileys usa la que trae por defecto.
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: 'silent' }),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  })

  sock.ev.on('creds.update', saveCreds)

  try {
    const metadata = await waitForMetadata(sock)
    const { jid, name } = channelFromMetadata(metadata)

    if (!/^\d+@newsletter$/.test(jid)) {
      throw new Error('WhatsApp no devolvio un JID de canal valido (1203...@newsletter).')
    }

    console.log(`Canal: ${name || '(sin nombre)'}`)
    console.log(`JID: ${jid}`)

    if (writeEnv) {
      const written = updateEnvFile(envPath, {
        CHANNEL_ENABLED: 'true',
        CHANNEL_JID: jid,
        CHANNEL_NAME: name,
      })
      console.log(`Actualizado ${path.basename(envPath)}: ${written.join(', ')}`)
    }
  } finally {
    await sock.end(undefined).catch(() => {})
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`[ERROR] ${error.message}`)
    process.exit(1)
  },
)
