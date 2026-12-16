import { AsyncLocalStorage } from 'node:async_hooks'
import diagnosticsChannel from 'node:diagnostics_channel'
import { perfEnabled } from './perf.js'

// Fases de una peticion HTTP real sin cambiar como se descarga: se escuchan los
// eventos que undici ya publica por diagnostics_channel y se asocian a la
// peticion en curso con AsyncLocalStorage.
//
// DNS, TCP y TLS llegan juntos en el evento de conexion de undici (connect).
// Para separarlos hay que medir fuera del bot (curl o un cliente propio).
const enabled = perfEnabled()
const storage = new AsyncLocalStorage()
const requestTimings = new WeakMap()
const connects = []

let channelsReady = false

function portOf(connectParams) {
  return Number(connectParams?.port || (connectParams?.protocol === 'https:' ? 443 : 80))
}

function hostPortOf(url) {
  try {
    const parsed = new URL(url)
    return {
      host: parsed.hostname,
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
    }
  } catch {
    return { host: '', port: 0 }
  }
}

function takeConnect(host, port, at) {
  for (let index = connects.length - 1; index >= 0; index -= 1) {
    const entry = connects[index]
    if (entry.assigned) continue
    if (entry.host !== host || entry.port !== port) continue
    if (!entry.endedAt || entry.endedAt > at) continue
    entry.assigned = true
    return entry
  }

  return null
}

function ensureChannels() {
  if (!enabled || channelsReady) return
  channelsReady = true

  diagnosticsChannel.subscribe('undici:client:beforeConnect', ({ connectParams }) => {
    connects.push({
      host: connectParams?.hostname || '',
      port: portOf(connectParams),
      startedAt: performance.now(),
      endedAt: 0,
      assigned: false,
      ip: null,
      family: null,
    })
    if (connects.length > 100) connects.splice(0, connects.length - 100)
  })

  diagnosticsChannel.subscribe('undici:client:connected', ({ connectParams, socket }) => {
    const host = connectParams?.hostname || ''
    const port = portOf(connectParams)

    for (let index = connects.length - 1; index >= 0; index -= 1) {
      const entry = connects[index]
      if (entry.host === host && entry.port === port && !entry.endedAt) {
        entry.endedAt = performance.now()
        entry.ip = socket?.remoteAddress || null
        entry.family = socket?.remoteFamily || null
        break
      }
    }
  })

  diagnosticsChannel.subscribe('undici:request:create', ({ request }) => {
    const timing = storage.getStore()
    if (!timing || timing.request) return
    timing.request = request
    requestTimings.set(request, timing)
  })

  diagnosticsChannel.subscribe('undici:client:sendHeaders', ({ request, socket }) => {
    const timing = requestTimings.get(request)
    if (!timing) return

    timing.sentAt = performance.now()
    timing.ip = socket?.remoteAddress || timing.ip
    timing.family = socket?.remoteFamily || timing.family
    timing.connect = takeConnect(timing.host, timing.port, timing.sentAt)
  })

  diagnosticsChannel.subscribe('undici:request:headers', ({ request }) => {
    const timing = requestTimings.get(request)
    if (timing) timing.headersAt = performance.now()
  })
}

// Devuelve un objeto de medicion para una URL (o null si PERF no esta activo).
export function createHttpTiming(url) {
  if (!enabled) return null
  ensureChannels()

  return {
    url,
    ...hostPortOf(url),
    startedAt: performance.now(),
    request: null,
    sentAt: 0,
    headersAt: 0,
    connect: null,
    ip: null,
    family: null,
  }
}

// Ejecuta la tarea dentro del contexto de la medicion para asociar sus eventos.
export function withHttpTiming(timing, task) {
  if (!timing) return task()
  return storage.run(timing, task)
}

function ms(value) {
  return `${Math.round(value)}ms`
}

// Datos listos para el meta de [PERF]. `transfer` se calcula cuando ya se
// consumio el cuerpo de la respuesta (el llamador lo hace antes de terminar).
export function httpDetails(timing) {
  if (!timing) return {}

  const now = performance.now()

  return {
    connect: timing.connect
      ? ms(timing.connect.endedAt - timing.connect.startedAt)
      : timing.sentAt
        ? 'reuse'
        : undefined,
    wait: timing.sentAt && timing.headersAt ? ms(timing.headersAt - timing.sentAt) : undefined,
    ttfb: timing.headersAt ? ms(timing.headersAt - timing.startedAt) : undefined,
    transfer: timing.headersAt ? ms(now - timing.headersAt) : undefined,
    family: timing.family || undefined,
    ip: timing.ip || undefined,
  }
}
