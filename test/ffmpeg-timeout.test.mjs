import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runProcess } from '../utils/mp3.js'

// Simula un ffmpeg colgado: el proceso arranca pero nunca termina. runProcess
// debe matarlo al vencer el timeout en vez de dejar la promesa pendiente para
// siempre (y con el proceso hijo vivo).
test('runProcess mata un proceso colgado y rechaza con TIMEOUT', async () => {
  const started = Date.now()
  const hung = ['-e', 'setTimeout(() => {}, 60000)']

  await assert.rejects(runProcess(process.execPath, hung, 300), (error) => {
    assert.equal(error.code, 'TIMEOUT')
    assert.match(error.message, /tardo demasiado/i)
    return true
  })

  assert.ok(Date.now() - started < 10000, 'el timeout no se aplicó')
})
