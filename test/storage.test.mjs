import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import config from '../config.js'

// utils/storage.js captura config.paths.stickers al cargarse y no acepta
// override por función. Como cada archivo corre en su propio proceso, mutamos
// la config en memoria ANTES del import: nunca se toca data/stickers real.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-storage-test-'))
const stickersDir = path.join(tmpDir, 'stickers')
config.paths.stickers = stickersDir

const storage = await import('../utils/storage.js')

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

test('stickerExists: nombres inexistentes o inválidos no lanzan', () => {
  assert.equal(storage.stickerExists('no-existe'), false)
  assert.equal(storage.stickerExists(''), false)
  assert.equal(storage.stickerExists('oscar'), false)
  assert.equal(storage.stickerExists('con\nsalto'), false)
})

test('saveSticker / stickerExists / listStickers / deleteSticker', () => {
  const buffer = Buffer.from('sticker-de-prueba')

  const first = storage.saveSticker('prueba', buffer)
  assert.deepEqual(first, { ok: true, name: 'prueba', replaced: false })
  assert.equal(storage.stickerExists('prueba'), true)
  assert.ok(storage.listStickers().includes('prueba'))

  const again = storage.saveSticker('prueba', buffer)
  assert.equal(again.ok, true)
  assert.equal(again.replaced, true)

  assert.equal(storage.deleteSticker('prueba').ok, true)
  assert.equal(storage.stickerExists('prueba'), false)
  assert.deepEqual(storage.deleteSticker('prueba'), {
    ok: false,
    error: 'No encontre el sticker "prueba".',
  })
})

test('listStickers: nombres unicode y archivos ajenos', () => {
  fs.writeFileSync(path.join(stickersDir, 'archivo-ajeno.txt'), 'basura')
  assert.equal(storage.saveSticker('🎉 oscar', Buffer.from('x')).ok, true)

  const names = storage.listStickers()
  assert.ok(names.includes('🎉 oscar'))
  assert.ok(!names.some((name) => name.includes('archivo-ajeno')))
  assert.equal(storage.deleteSticker('🎉 oscar').ok, true)
})

test('saveSticker: valida nombres vacíos, largos y con control', () => {
  assert.equal(storage.saveSticker('   ', Buffer.from('x')).ok, false)
  assert.equal(storage.saveSticker('a'.repeat(61), Buffer.from('x')).ok, false)
  assert.equal(storage.saveSticker('mal\nname', Buffer.from('x')).ok, false)
  assert.equal(storage.listStickers().length, 0)
})
