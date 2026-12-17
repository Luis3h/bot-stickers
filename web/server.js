import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'

import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'

import config from '../config.js'
import { healthStatus } from '../utils/health.js'
import { memoryStats, setEvilMode } from '../utils/memory.js'
import { statsSnapshot } from '../utils/stats.js'
import { sendTracked } from '../utils/outgoing.js'
import { kvSet } from '../utils/db.js'
import { openPollSnapshots } from '../utils/polls.js'
import { getLines, subscribe, installConsoleCapture } from '../utils/logbus.js'
import { listCommandNames, listCommands } from '../utils/commands.js'
import {
  applyChannelCommands,
  applyChannelTagAll,
  channelCommandsSnapshot,
  channelSettings,
  channelTagAll,
} from '../utils/channel.js'

const WS_OPEN = WebSocket.OPEN
// La lista de grupos cambia poco: 5 minutos de cache evitan golpear a Baileys.
const GROUPS_CACHE_TTL = 5 * 60 * 1000
// Si WhatsApp responde rate-overlimit se espera antes de reintentar, con
// espera exponencial entre 1 y 10 minutos.
const GROUPS_BACKOFF_BASE = 60 * 1000
const GROUPS_BACKOFF_MAX = 10 * 60 * 1000

let app = null
let server = null
let wss = null
let running = false
let realtimeTimer = null
let groupsCache = { at: 0, data: null }
let groupsPending = null
let groupsBackoff = { until: 0, delay: 0 }
const clients = new Map() // ws -> unsubscribe

function panelConfig() {
  return config.panel || {}
}

function panelToken() {
  const name = panelConfig().tokenEnv || 'PANEL_TOKEN'
  const value = process.env[name]
  return value ? String(value) : ''
}

function tokenFromQuery(req) {
  const value = req.query?.token
  return typeof value === 'string' ? value : ''
}

function tokenFromHeader(req) {
  const value = req.headers?.['x-panel-token']
  return typeof value === 'string' ? value : ''
}

function tokenFromUrl(url) {
  return url?.searchParams?.get('token') || ''
}

// El navegador solo se abre en un arranque normal del panel: nunca bajo
// `npm test` ni cuando se pide explicitamente no abrirlo.
function shouldOpenPanelBrowser() {
  const flag = String(process.env.NO_OPEN_PANEL || '').trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(flag)) return false
  if (process.env.NODE_TEST_CONTEXT) return false
  if (process.env.NODE_ENV === 'test') return false
  if (process.env.npm_lifecycle_event === 'test') return false
  if (process.argv.some((arg) => arg === '--test' || arg.startsWith('--test-'))) return false
  return true
}

function panelUrl(host, port, token) {
  const displayHost = !host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
  const base = `http://${displayHost}:${port}/`
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}

// Abre la URL en el navegador predeterminado de Windows. Cualquier fallo se
// ignora: el panel y el bot siguen funcionando aunque no haya navegador.
function openPanelBrowser(url) {
  if (process.platform !== 'win32') return

  try {
    const child = spawn('cmd', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.on('error', () => {})
    child.unref()
  } catch {
    // Sin interfaz grafica o sin navegador: no pasa nada.
  }
}

function emptyGroups() {
  return { groups: [], total: 0, primary: null }
}

// Baileys lanza un Boom con message 'rate-overlimit' (o status 429) cuando
// WhatsApp limita las consultas. Se aceptan tambien variantes de texto.
function isRateLimitError(error) {
  const message = String(error?.message || '').toLowerCase()
  if (message.includes('rate-overlimit') || message.includes('rate limit') || message.includes('too many requests')) {
    return true
  }
  const status = error?.output?.statusCode ?? error?.statusCode ?? error?.data
  return Number(status) === 429
}

// Consulta real a WhatsApp. Nunca rechaza: si falla devuelve la ultima lista
// cacheada y, si el error es rate-overlimit, activa una espera antes de
// volver a intentarlo.
async function fetchGroups(sock) {
  try {
    const map = await sock.groupFetchAllParticipating()
    const groups = Object.values(map || {})
      .filter((meta) => meta?.id)
      .map((meta) => ({
        jid: String(meta.id),
        subject: String(meta.subject || 'Sin nombre'),
        members: Array.isArray(meta.participants) ? meta.participants.length : 0,
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject, 'es'))

    const primaryJid = String(config.onlyGroupJid || '').trim()
    const primary = groups.find((group) => group.jid === primaryJid) || groups[0] || null
    const data = { groups, total: groups.length, primary }
    groupsCache = { at: Date.now(), data }
    groupsBackoff = { until: 0, delay: 0 }
    return data
  } catch (error) {
    console.log(`[PANEL] No pude leer la lista de grupos: ${error.message}`)
    if (isRateLimitError(error)) {
      const delay = Math.min(
        groupsBackoff.delay ? groupsBackoff.delay * 2 : GROUPS_BACKOFF_BASE,
        GROUPS_BACKOFF_MAX,
      )
      groupsBackoff = { until: Date.now() + delay, delay }
      console.log(`[PANEL] WhatsApp limito la consulta de grupos; reintento en ${Math.round(delay / 1000)} s`)
    }
    return groupsCache.data || emptyGroups()
  }
}

// Lista de grupos donde participa el bot, con su numero real de integrantes.
// Se cachea para no golpear a Baileys en cada refresco del panel.
async function groupsSnapshot(getSock) {
  const sock = getSock?.()
  if (!sock || typeof sock.groupFetchAllParticipating !== 'function') return emptyGroups()

  const now = Date.now()
  if (groupsCache.data && now - groupsCache.at < GROUPS_CACHE_TTL) return groupsCache.data
  // Espera activa por rate-overlimit: se responde con lo ultimo cacheado.
  if (now < groupsBackoff.until) return groupsCache.data || emptyGroups()

  // Si ya hay una lista (aunque este vencida) se devuelve al instante y se
  // refresca en segundo plano: el panel no espera a WhatsApp.
  if (groupsCache.data) {
    if (!groupsPending) {
      groupsPending = fetchGroups(sock).finally(() => {
        groupsPending = null
      })
    }
    return groupsCache.data
  }

  if (groupsPending) return groupsPending
  groupsPending = fetchGroups(sock).finally(() => {
    groupsPending = null
  })
  return groupsPending
}

function channelSnapshot() {
  const settings = channelSettings()
  const names = listCommandNames()
  return {
    enabled: settings.enabled,
    jid: settings.jid,
    name: settings.name,
    tagStickers: settings.tagStickers,
    mirrorStickers: settings.mirrorStickers,
    tagAll: channelTagAll(),
    commands: channelCommandsSnapshot(names),
  }
}

function aiSnapshot() {
  const ai = config.ai || {}
  return {
    enabled: ai.enabled !== false,
    model: ai.model || null,
    provider: ai.provider || null,
    temperature: typeof ai.temperature === 'number' ? ai.temperature : null,
    maxCompletionTokens: ai.maxCompletionTokens ?? ai.maxTokens ?? null,
    maxReplyChars: ai.maxReplyChars ?? null,
    memoryTurns: ai.memoryTurns ?? null,
    historyMaxChars: ai.historyMaxChars ?? null,
    maxInputChars: ai.maxInputChars ?? null,
    dailyPerUser: ai.dailyPerUser ?? null,
    webSearch: ai.webSearch ?? null,
    timeoutMs: ai.timeoutMs ?? null,
  }
}

function sameOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return true
  try {
    const parsed = new URL(origin)
    const protocol = req.socket?.encrypted ? 'https:' : 'http:'
    return parsed.host === req.headers.host && parsed.protocol === protocol
  } catch {
    return false
  }
}

function isAllowedJid(value) {
  if (typeof value !== 'string') return false
  const jid = value.trim()
  return (
    jid.endsWith('@g.us') ||
    jid.endsWith('@s.whatsapp.net') ||
    jid.startsWith('@g.us') ||
    jid.startsWith('@s.whatsapp.net')
  )
}

function socketInfo(sock) {
  const id = sock?.user?.id || null
  const state = sock?.ws?.readyState ?? sock?.socket?.readyState ?? sock?.connection?.readyState
  const connected = Boolean(id) && (state == null || state === WS_OPEN)
  return { user: { id }, connected }
}

function authMiddleware(req, res, next) {
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Solo mismo origen' })
  const token = tokenFromQuery(req) || tokenFromHeader(req)
  if (!token || token !== panelToken()) return res.status(401).json({ error: 'Token incorrecto' })
  next()
}

function sendJson(ws, payload) {
  if (ws.readyState !== WS_OPEN) return
  try {
    ws.send(JSON.stringify(payload))
  } catch {
    // Conexión muriendo; el evento close limpiará el suscriptor.
  }
}

function handleUpgrade(req, socket, head) {
  let url
  try {
    url = new URL(req.url || '/', 'http://localhost')
  } catch {
    socket.destroy()
    return
  }

  if (url.pathname !== '/ws') {
    socket.destroy()
    return
  }

  if (!sameOrigin(req) || tokenFromUrl(url) !== panelToken()) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    socket.destroy()
    return
  }

  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
}

function buildRoutes() {
  const panel = panelConfig()
  const getSock = typeof this.getSock === 'function' ? this.getSock : null
  const sendCommand = typeof this.sendCommand === 'function' ? this.sendCommand : null

  app.disable('x-powered-by')

  app.use((req, res, next) => {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Solo mismo origen' })
    next()
  })
  app.use(express.json({ limit: '32kb' }))
  app.use('/api', authMiddleware)

  const stateHandler = async (req, res) => {
    try {
      const groups = await groupsSnapshot(getSock)
      res.json({
        health: healthStatus(),
        memory: memoryStats(),
        socket: socketInfo(getSock?.()),
        permissions: {
          allowSend: panel.allowSend !== false,
          allowCommands: panel.allowCommands !== false,
          allowPause: panel.allowPause !== false,
        },
        ai: aiSnapshot(),
        channel: channelSnapshot(),
        groups: groups.groups,
        groupsTotal: groups.total,
        primaryGroup: groups.primary,
        polls: openPollSnapshots(),
        serverTime: new Date().toISOString(),
      })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  }

  app.get('/api/status', stateHandler)
  app.get('/api/state', stateHandler)

  app.get('/api/logs', (req, res) => {
    const n = Number.parseInt(String(req.query.lines ?? '200'), 10)
    res.json({ lines: getLines(Number.isFinite(n) ? n : 200) })
  })

  app.get('/api/tools', (req, res) => {
    try {
      res.json({ tools: listCommands() })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.get('/api/stats', (req, res) => {
    try {
      res.json(statsSnapshot())
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.get('/api/qr', (req, res) => {
    const file = path.join(config.paths.root, 'qr.png')
    res.set('Cache-Control', 'no-store')
    fs.access(file, fs.constants.R_OK, (error) => {
      if (error) return res.status(404).json({ error: 'QR no disponible' })
      res.sendFile(file)
    })
  })

  app.get('/api/polls', (req, res) => {
    try {
      res.json(openPollSnapshots())
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/send', async (req, res) => {
    if (panel.allowSend === false) return res.status(403).json({ error: 'Envío desactivado' })

    const { jid, text } = req.body || {}
    if (!isAllowedJid(jid)) return res.status(400).json({ error: 'JID inválido' })
    if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Texto vacío' })

    const sock = getSock?.()
    if (!sock) return res.status(503).json({ error: 'Socket no disponible' })

    try {
      const result = await sendTracked(sock, jid.trim(), { text: text.slice(0, 4096) })
      res.json({ ok: true, id: result?.key?.id || null })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/command', async (req, res) => {
    if (panel.allowCommands === false) return res.status(403).json({ error: 'Comandos desactivados' })

    const { jid, command, argsText } = req.body || {}
    if (!isAllowedJid(jid)) return res.status(400).json({ error: 'JID inválido' })
    if (typeof command !== 'string' || !command.trim()) return res.status(400).json({ error: 'Comando vacío' })

    if (!sendCommand) return res.status(503).json({ error: 'Executor de comandos no disponible' })

    try {
      await sendCommand(jid.trim(), command.trim(), typeof argsText === 'string' ? argsText : '')
      res.json({ ok: true })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/pause', (req, res) => {
    if (panel.allowPause === false) return res.status(403).json({ error: 'Pausa desactivada' })

    const paused = req.body?.paused
    if (typeof paused !== 'boolean') return res.status(400).json({ error: 'paused debe ser booleano' })

    try {
      kvSet('paused', paused)
      res.json({ ok: true, paused })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/evil', (req, res) => {
    const enabled = req.body?.enabled
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled debe ser booleano' })

    try {
      res.json({ ok: true, evil: setEvilMode(enabled) })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/ai/config', (req, res) => {
    try {
      const body = req.body || {}
      const ai = config.ai || (config.ai = {})
      const numericFields = [
        'temperature',
        'maxCompletionTokens',
        'maxReplyChars',
        'memoryTurns',
        'historyMaxChars',
        'maxInputChars',
        'dailyPerUser',
        'timeoutMs',
      ]
      const updates = {}
      for (const field of numericFields) {
        const value = body[field]
        if (value === undefined) continue
        const num = Number(value)
        if (!Number.isFinite(num)) return res.status(400).json({ error: `${field} debe ser un numero` })
        ai[field] = Math.max(0, num)
        updates[field] = ai[field]
      }
      if (typeof body.enabled === 'boolean') {
        ai.enabled = body.enabled
        updates.enabled = body.enabled
      }
      if (typeof body.webSearch === 'boolean') {
        ai.webSearch = body.webSearch
        updates.webSearch = body.webSearch
      }
      if (typeof body.model === 'string' && body.model.trim()) {
        ai.model = body.model.trim()
        updates.model = ai.model
      }
      kvSet('aiConfig', updates)
      res.json({ ok: true, ai: aiSnapshot() })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/permissions', (req, res) => {
    try {
      const body = req.body || {}
      const panel = config.panel || (config.panel = {})
      const updates = {}
      for (const key of ['allowSend', 'allowCommands', 'allowPause']) {
        const value = body[key]
        if (typeof value !== 'boolean') continue
        panel[key] = value
        updates[key] = value
      }
      kvSet('panelPermissions', updates)
      res.json({
        ok: true,
        permissions: {
          allowSend: panel.allowSend !== false,
          allowCommands: panel.allowCommands !== false,
          allowPause: panel.allowPause !== false,
        },
      })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.post('/api/channel/config', (req, res) => {
    try {
      const body = req.body || {}
      if (!body.commands || typeof body.commands !== 'object' || Array.isArray(body.commands)) {
        return res.status(400).json({ error: 'commands debe ser un objeto' })
      }
      if (body.tagAll !== undefined && typeof body.tagAll !== 'boolean') {
        return res.status(400).json({ error: 'tagAll debe ser booleano' })
      }

      const names = listCommandNames()
      const current = channelCommandsSnapshot(names)
      const next = {}
      for (const name of names) {
        const raw = body.commands[name]
        if (raw === undefined) {
          next[name] = current[name]
          continue
        }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          return res.status(400).json({ error: `${name} debe ser un objeto` })
        }
        for (const key of ['tag', 'mirror']) {
          if (raw[key] !== undefined && typeof raw[key] !== 'boolean') {
            return res.status(400).json({ error: `${name}.${key} debe ser booleano` })
          }
        }
        next[name] = {
          tag: typeof raw.tag === 'boolean' ? raw.tag : current[name].tag,
          mirror: typeof raw.mirror === 'boolean' ? raw.mirror : current[name].mirror,
        }
      }

      const saved = applyChannelCommands(next, names)
      kvSet('channelCommands', saved)
      if (typeof body.tagAll === 'boolean') {
        applyChannelTagAll(body.tagAll)
        kvSet('channelTagAll', body.tagAll)
      }
      res.json({ ok: true, channel: channelSnapshot() })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }))
  app.use(express.static(path.join(config.paths.root, 'web', 'public')))
}

export function startPanel({ getSock, sendCommand, openBrowser = false } = {}) {
  const panel = panelConfig()

  if (panel.enabled === false) {
    console.log('[PANEL] Panel web desactivado (config.panel.enabled = false).')
    return null
  }

  const token = panelToken()
  if (!token) {
    console.warn(`[PANEL] Panel no iniciado: define ${panel.tokenEnv || 'PANEL_TOKEN'} en .env.`)
    return null
  }

  if (running) return server

  installConsoleCapture()

  app = express()
  buildRoutes.call({ getSock, sendCommand })

  server = createServer(app)
  wss = new WebSocketServer({ noServer: true })

  wss.on('connection', (ws) => {
    sendJson(ws, { type: 'history', lines: getLines(50) })
    const unsubscribe = subscribe((entry) => sendJson(ws, { type: 'log', line: entry }))
    clients.set(ws, unsubscribe)

    const cleanup = () => {
      unsubscribe()
      clients.delete(ws)
    }
    ws.on('close', cleanup)
    ws.on('error', cleanup)
  })

  server.on('upgrade', handleUpgrade)
  server.on('error', (error) => console.error(`[PANEL] Error del servidor: ${error.message}`))

  const host = panel.host || '127.0.0.1'
  const port = Number(panel.port || 8787)
  server.listen(port, host, () => {
    console.log(`[PANEL] Panel web en http://${host}:${port} (token requerido).`)
    if (openBrowser && shouldOpenPanelBrowser()) {
      openPanelBrowser(panelUrl(host, port, token))
      console.log('[PANEL] Abriendo el panel en el navegador...')
    }
  })

  // Push periodico de estado y stats a los clientes conectados por WS (tiempo real).
  realtimeTimer = setInterval(() => {
    const payload = { type: 'health', data: healthStatus() }
    for (const ws of clients.keys()) sendJson(ws, payload)
    for (const ws of clients.keys()) sendJson(ws, { type: 'stats', data: statsSnapshot() })
  }, 5000)
  realtimeTimer.unref?.()

  running = true
  return server
}

export function stopPanel() {
  if (!running) return Promise.resolve()

  running = false
  groupsCache = { at: 0, data: null }
  groupsPending = null

  for (const [ws, unsubscribe] of clients) {
    try {
      unsubscribe()
    } catch {
      // ignore
    }
    try {
      ws.close(1001, 'Panel detenido')
    } catch {
      // ignore
    }
  }
  clients.clear()

  const wssClose = new Promise((resolve) => {
    if (!wss) return resolve()
    wss.close(() => resolve())
  })
  const serverClose = new Promise((resolve) => {
    if (!server) return resolve()
    server.close(() => resolve())
  })

  if (realtimeTimer) clearInterval(realtimeTimer)
  realtimeTimer = null

  app = null
  server = null
  wss = null

  return Promise.all([wssClose, serverClose]).then(() => {})
}

