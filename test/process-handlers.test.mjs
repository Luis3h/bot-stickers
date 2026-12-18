import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)

const run = (script) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    encoding: 'utf8',
  })

test('uncaughtException registra el error y sale con código 1', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: (code) => process.exit(code) })
setTimeout(() => { throw new Error('boom') }, 0)
`)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /Error no controlado/)
})

test('unhandledRejection solo loguea y el proceso sigue vivo', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: () => process.exit(99) })
Promise.reject(new Error('rechazo'))
setTimeout(() => { console.log('sigue vivo'); process.exit(0) }, 100)
`)
  assert.equal(result.status, 0)
  assert.match(result.stdout, /Promesa rechazada sin manejar/)
  assert.match(result.stdout, /sigue vivo/)
})

test('si la limpieza fatal falla, igual sale con código 1', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: () => { console.log('limpieza intentada'); throw new Error('limpieza rota') } })
setTimeout(() => { throw new Error('boom') }, 0)
`)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /limpieza intentada/)
})
