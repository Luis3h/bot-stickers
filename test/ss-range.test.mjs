import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import config from '../config.js'

// Importar utils/commands.js carga todos los comandos y algunos inicializan
// SQLite: se apunta a una base temporal ya migrada para no tocar data/.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-ss-range-'))
const dbFile = path.join(tmpDir, 'test.sqlite')
const seed = new Database(dbFile)
seed.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)')
seed.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('legacy_migrated_v1', 'true')
seed.close()

config.paths.db = dbFile
const dbApi = await import('../utils/db.js')
dbApi.initDb(dbFile)
const { routeMediaCommand } = await import('../utils/commands.js')
const { parseStickerArgs } = await import('../utils/stickerargs.js')
const { audioEncodeArgs } = await import('../utils/sound/media.js')

after(() => {
  try {
    dbApi.closeDb()
  } catch {}
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const TIKTOK = 'https://www.tiktok.com/@xmeumii/video/7712499133797453076'

// Mismo recorrido que hace el bot: quita la mencion y enruta el texto.
function route(text) {
  const question = text.replace(/^@Pixel bot\s*/i, '')
  const routed = routeMediaCommand(question, '')
  return { routed, parsed: routed ? parseStickerArgs(routed.argsText) : null }
}

test('mensaje exacto multilinea: .ss de 0 a 21 con el enlace de TikTok', () => {
  const text = `@Pixel bot desde 0:00
Hasta 0:21


Animado


${TIKTOK}`
  const { routed, parsed } = route(text)

  assert.equal(routed.name, 'ss')
  assert.equal(parsed.start, 0)
  assert.equal(parsed.end, 21)
  assert.equal(parsed.argsText, TIKTOK)
})

test('variantes del mensaje: una linea, "hasta" minuscula y con la palabra sticker', () => {
  const variants = [
    `@Pixel bot desde 0:00 hasta 0:21 Animado ${TIKTOK}`,
    `@Pixel bot desde 0:00\nhasta 0:21\n\nAnimado\n\n${TIKTOK}`,
    `@Pixel bot sticker animado desde 0:00 hasta 0:21 ${TIKTOK}`,
    `@Pixel bot animado\n0:00\n0:21\n${TIKTOK}`,
  ]

  for (const text of variants) {
    const { routed, parsed } = route(text)
    assert.equal(routed.name, 'ss', text)
    assert.equal(parsed.start, 0, text)
    assert.equal(parsed.end, 21, text)
  }
})

test('audio con rango: recodifica desde 0, sin -c copy y con duracion exacta', () => {
  const args = audioEncodeArgs({
    inputPath: 'entrada.mp4',
    outputPath: 'salida.ogg',
    duration: 15,
    bitrate: 32,
    start: 10,
  })

  const inputIndex = args.indexOf('-i')
  const seekIndex = args.indexOf('-ss')
  assert.ok(inputIndex > 0)
  assert.ok(seekIndex >= 0 && seekIndex < inputIndex, '-ss va antes de -i')

  const filter = args[args.indexOf('-af') + 1]
  assert.match(filter, /asetpts=PTS-STARTPTS/)
  assert.match(filter, /aresample=async=1/)
  assert.match(filter, /apad/)
  assert.match(filter, /atrim=duration=15/)

  assert.ok(!args.includes('copy'), 'el audio se recodifica, nunca -c copy')

  const codecIndex = args.indexOf('-c:a')
  assert.equal(args[codecIndex + 1], 'libopus')
  assert.equal(args[args.indexOf('-t') + 1], '15')
  assert.equal(args[args.indexOf('-ar') + 1], '24000')
  assert.equal(args[args.indexOf('-ac') + 1], '1')
})

test('audio sin rango: no agrega -ss y conserva el mismo filtro', () => {
  const args = audioEncodeArgs({
    inputPath: 'entrada.mp4',
    outputPath: 'salida.ogg',
    duration: 21,
    bitrate: 28,
    start: 0,
  })

  assert.equal(args.includes('-ss'), false)
  assert.match(args[args.indexOf('-af') + 1], /atrim=duration=21/)
})
