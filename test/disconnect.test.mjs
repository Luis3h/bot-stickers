import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { DisconnectReason } from '@whiskeysockets/baileys'
import config from '../config.js'

// handleMessage carga todos los comandos y varios usan SQLite: apuntamos la
// base a un archivo temporal ya "migrado" para no tocar data/.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-disconnect-test-'))
const dbFile = path.join(tmpDir, 'test.sqlite')
const seed = new Database(dbFile)
seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
seed.close()

config.paths.db = dbFile

const dbApi = await import('../utils/db.js')
dbApi.initDb(dbFile)
const { handleMessage } = await import('../utils/commands.js')

after(() => {
  dbApi.closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const GROUP = '120363000000000001@g.us'
const OWNER = '222222222222@s.whatsapp.net'
// Las pruebas no cargan .env: fijamos el grupo ficticio para ejercitar el acceso.
config.onlyGroupJid = GROUP

let messageSeq = 0
function fakeMessage(text, participant = OWNER) {
  return {
    key: { remoteJid: GROUP, fromMe: false, participant, id: `disconnect-${++messageSeq}` },
    message: { conversation: text },
    pushName: 'Prueba',
  }
}

function closedError() {
  const error = new Error('Connection Closed')
  error.output = { statusCode: DisconnectReason.connectionClosed }
  return error
}

const groupMetadata = async () => ({
  id: GROUP,
  subject: 'Grupo de prueba',
  participants: [{ id: OWNER, admin: null }],
})

test('si el socket cae a mitad del envío, el mensaje no tumba el proceso ni insiste', async () => {
  const sent = []
  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    groupMetadata,
    sendMessage: async (jid, content) => {
      sent.push(content)
      // La reacción ⏳ sale antes que el comando; el envío real ya encuentra
      // la conexión cerrada.
      if (content?.react) return { key: { id: `react-${sent.length}` } }
      throw closedError()
    },
  }

  // No debe rechazar: el error se maneja dentro de la cola del comando.
  await handleMessage(sock, fakeMessage('.ship ana y beto'), '.ship ana y beto')

  const reactions = sent.filter((content) => content?.react).map((content) => content.react.text)
  assert.deepEqual(reactions, ['⏳'], 'no debe reaccionar con ❌ sobre un socket cerrado')
  assert.ok(
    sent.some((content) => typeof content?.text === 'string' && /SHIP/i.test(content.text)),
    'el comando llegó a intentar responder',
  )
})

test('tras un fallo de envío, el bot avisa y la siguiente respuesta sí sale', async () => {
  const sent = []
  let failures = 1
  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    groupMetadata,
    sendMessage: async (jid, content) => {
      sent.push(content)
      if (content?.react) return { key: { id: `react-${sent.length}` } }
      if (failures > 0) {
        failures -= 1
        throw new Error('socket caído')
      }
      return { key: { id: `sent-${sent.length}` } }
    },
  }

  await handleMessage(sock, fakeMessage('.ship ana y beto'), '.ship ana y beto')

  const texts = sent.filter((content) => typeof content?.text === 'string').map((content) => content.text)
  assert.match(texts.at(-1), /No pude completar \.ship/)
})
