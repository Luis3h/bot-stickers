import test from 'node:test'
import assert from 'node:assert/strict'
import { httpDetails } from '../utils/http-timing.js'

test('httpDetails: sin medicion no agrega datos', () => {
  assert.deepEqual(httpDetails(null), {})
})

test('httpDetails: resume conexion, espera, primer byte y transferencia', () => {
  const now = performance.now()
  const timing = {
    startedAt: now - 100,
    sentAt: now - 80,
    headersAt: now - 20,
    connect: { startedAt: 1000, endedAt: 1050 },
    family: 'IPv4',
    ip: '203.0.113.7',
  }

  const details = httpDetails(timing)

  assert.equal(details.connect, '50ms')
  assert.equal(details.wait, '60ms')
  assert.equal(details.ttfb, '80ms')
  assert.match(details.transfer, /^\d+ms$/)
  assert.equal(details.family, 'IPv4')
  assert.equal(details.ip, '203.0.113.7')
})

test('httpDetails: una conexion reutilizada no inventa un connect', () => {
  const now = performance.now()
  const timing = {
    startedAt: now - 100,
    sentAt: now - 90,
    headersAt: now - 10,
    connect: null,
    family: 'IPv6',
    ip: '::1',
  }

  const details = httpDetails(timing)

  assert.equal(details.connect, 'reuse')
  assert.equal(details.family, 'IPv6')
})
