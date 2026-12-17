import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { updateEnvFile } from '../scripts/env-file.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-env-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

function writeTemp(name, text) {
  const file = path.join(dir, name)
  fs.writeFileSync(file, text)
  return file
}

test('updateEnvFile reemplaza claves y conserva comentarios y orden', () => {
  const file = writeTemp('reemplaza.env', '# canal\r\nCHANNEL_JID=viejo\r\nOTRA=1\r\n')

  const written = updateEnvFile(file, { CHANNEL_JID: '1203...@newsletter' })

  assert.deepEqual(written, ['CHANNEL_JID'])
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    '# canal\r\nCHANNEL_JID=1203...@newsletter\r\nOTRA=1\r\n',
  )
})

test('updateEnvFile agrega las claves que faltan al final', () => {
  const file = writeTemp('agrega.env', 'A=1\n')

  const written = updateEnvFile(file, { B: '2', C: '3' })

  assert.deepEqual(written, ['B', 'C'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'A=1\nB=2\nC=3\n')
})

test('updateEnvFile no toca claves comentadas y respeta archivos sin salto final', () => {
  const file = writeTemp('comentada.env', '# CHANNEL_JID=ejemplo\nA=1')

  updateEnvFile(file, { CHANNEL_JID: '1203...@newsletter' })

  assert.equal(
    fs.readFileSync(file, 'utf8'),
    '# CHANNEL_JID=ejemplo\nA=1\nCHANNEL_JID=1203...@newsletter',
  )
})

test('updateEnvFile crea el archivo si no existe', () => {
  const file = path.join(dir, 'nuevo.env')

  const written = updateEnvFile(file, { CHANNEL_ENABLED: 'true' })

  assert.deepEqual(written, ['CHANNEL_ENABLED'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'CHANNEL_ENABLED=true\n')
})
