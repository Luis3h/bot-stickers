const TOKEN_KEY = 'pixelbot.panel.token'
const THEME_KEY = 'pixelbot.panel.theme'
const MAX_LOG_LINES = 500
const MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']
let channelCommandNames = []
// El estado tambien llega por WebSocket; este sondeo es solo un respaldo.
const STATE_POLL_MS = 60000

const $ = (selector) => document.querySelector(selector)
const setText = (selector, value) => {
  const node = $(selector)
  if (node) node.textContent = value ?? '—'
}

const TAB_META = {
  resumen: { title: 'Resumen', sub: 'Estado del bot en tiempo real' },
  control: { title: 'Control y Acciones', sub: 'Envía mensajes y ejecuta comandos' },
  ia: { title: 'IA y Herramientas', sub: 'Gemini y herramientas disponibles' },
}

let token = localStorage.getItem(TOKEN_KEY) || ''

// El panel puede abrirse con ?token=... (lo usa el arranque automatico del
// navegador): se guarda para entrar directo y se quita de la barra de direcciones.
const urlToken = new URLSearchParams(location.search).get('token') || ''
if (urlToken) {
  token = urlToken
  localStorage.setItem(TOKEN_KEY, token)
  try {
    const clean = new URL(location.href)
    clean.searchParams.delete('token')
    history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`)
  } catch {
    // ignore
  }
}
let ws = null
let reconnectTimer = null
let toastTimer = null
let authorized = false
let paused = false
let evil = false
let theme = localStorage.getItem(THEME_KEY) || 'dark'
let lastStatus = null
let logEntries = []
let toolsCache = []
let toolsQuery = ''
let toolsCategory = 'all'
let groupOptionsKey = ''
let statePolling = false

const numberFmt = (value) => new Intl.NumberFormat('es').format(Number(value) || 0)

function toast(message, kind = '') {
  const box = $('#toast')
  box.textContent = message
  box.className = `show ${kind}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    box.className = ''
  }, 4000)
}

function showGate(message = '') {
  authorized = false
  $('#gate-error').textContent = message
  $('#token-gate').hidden = false
  $('#app').hidden = true
  clearTimeout(reconnectTimer)
  if (ws) {
    try {
      ws.close()
    } catch {
      // ignore
    }
    ws = null
  }
}

function hideGate() {
  $('#token-gate').hidden = true
  $('#app').hidden = false
  authorized = true
}

function applyTheme() {
  document.documentElement.dataset.theme = theme
  const button = $('#btn-theme')
  if (button) button.textContent = theme === 'dark' ? '🌙 Tema' : '☀️ Tema'
}

function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark'
  localStorage.setItem(THEME_KEY, theme)
  applyTheme()
}

function setTab(name) {
  const meta = TAB_META[name] || TAB_META.resumen
  for (const item of document.querySelectorAll('.nav-item')) {
    item.classList.toggle('active', item.dataset.tab === name)
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.classList.toggle('active', panel.id === `tab-${name}`)
  }
  setText('#page-title', meta.title)
  setText('#page-sub', meta.sub)
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (token) headers['x-panel-token'] = token

  let response
  try {
    response = await fetch(url, { ...options, headers })
  } catch (error) {
    toast(`Sin conexión con el panel: ${error.message}`, 'error')
    throw error
  }

  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    token = ''
    showGate('Token incorrecto')
    toast('Token incorrecto', 'error')
    throw new Error('Token incorrecto')
  }

  if (!response.ok) {
    let message = `HTTP ${response.status}`
    try {
      const body = await response.json()
      if (body?.error) message = body.error
    } catch {
      // ignore
    }
    toast(message, 'error')
    throw new Error(message)
  }

  return response
}

async function apiJson(url, options = {}) {
  const response = await apiFetch(url, options)
  return response.json()
}

function postJson(url, body) {
  return apiJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function formatTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '--:--:--'
    : date.toLocaleTimeString([], { hour12: false })
}

function formatDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

function timeAgo(value) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return '—'
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return `hace ${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `hace ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours}h`
  return `hace ${Math.floor(hours / 24)}d`
}

function uptime(value) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return '—'
  let seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  const days = Math.floor(seconds / 86400)
  seconds %= 86400
  const hours = Math.floor(seconds / 3600)
  seconds %= 3600
  const minutes = Math.floor(seconds / 60)
  seconds %= 60
  return `${days}d ${hours}h ${minutes}m ${seconds}s`
}

function pill(selector, text, kind = '') {
  const node = $(selector)
  if (!node) return
  node.textContent = text
  node.className = `pill ${kind}`.trim()
}

function setConnection(connected, user) {
  const label = connected ? 'Conectado' : 'Desconectado'
  $('#header-dot').className = `dot${connected ? ' ok' : ''}`
  $('#side-dot').className = `dot${connected ? ' ok' : ''}`
  $('#conn-pill').className = `pill ${connected ? 'ok' : 'bad'}`
  setText('#conn-text', label)
  setText('#side-conn', label)
  setText('#side-user', user || 'WhatsApp')
}

function syncMode() {
  $('#mode-normal').className = `seg${evil ? '' : ' active normal'}`
  $('#mode-evil').className = `seg${evil ? ' active evil' : ''}`
}

function syncPause() {
  const button = $('#btn-pause')
  button.textContent = paused ? 'Reanudar' : 'Pausar'
  button.className = `btn ${paused ? 'primary' : 'danger'}`
  pill('#stat-paused', paused ? 'PAUSADO' : 'activo', paused ? 'warn' : 'ok')
}

function renderStatus(data) {
  if (data?.health || data?.memory || data?.socket) {
    lastStatus = {
      ...(lastStatus || {}),
      ...data,
      health: { ...(lastStatus?.health || {}), ...(data.health || {}) },
    }
  }
  const health = data?.health || data || {}
  const memory = data?.memory || lastStatus?.memory || {}
  const socket = data?.socket || lastStatus?.socket
  const connected = socket ? Boolean(socket.connected) : Boolean(health.connected)

  setConnection(connected, socket?.user?.id || null)
  pill('#stat-stale', health.stale ? 'SIN LATIDO' : 'latido ok', health.stale ? 'bad' : 'ok')
  setText('#stat-user', socket?.user?.id || '—')
  setText('#stat-uptime', uptime(health.startedAt))
  setText('#stat-last-message', health.lastMessageAt ? timeAgo(health.lastMessageAt) : '—')

  paused = Boolean(memory.paused)
  evil = Boolean(memory.evil)
  syncPause()
  syncMode()
  pill('#stat-evil', evil ? 'Evil' : 'Normal', evil ? 'violet' : '')
}

function emptyState(text = 'Sin datos') {
  const node = document.createElement('p')
  node.className = 'empty'
  node.textContent = text
  return node
}

function renderStats(data) {
  const totals = data?.totals || {}
  setText('#stat-messages', numberFmt(totals.messages))
  setText('#stat-commands', numberFmt(totals.commands))
  setText('#stat-stickers', numberFmt(totals.stickers))
  setText('#stat-members', numberFmt(totals.members))

  const commands = Array.isArray(data?.topCommands) ? data.topCommands : []
  const container = $('#top-commands')
  const max = Math.max(1, ...commands.map((row) => Number(row.count) || 0))
  const total = commands.reduce((sum, row) => sum + (Number(row.count) || 0), 0)
  setText('#top-commands-total', total ? `${numberFmt(total)} usos` : '')

  if (!commands.length) {
    container.replaceChildren(emptyState('Aún no hay comandos registrados.'))
  } else {
    container.replaceChildren(
      ...commands.map((row) => {
        const item = document.createElement('div')
        item.className = 'rank-row'

        const name = document.createElement('span')
        name.className = 'rank-name'
        name.textContent = row.name || '—'

        const bar = document.createElement('div')
        bar.className = 'rank-bar'
        const fill = document.createElement('i')
        fill.style.width = `${Math.round(((Number(row.count) || 0) / max) * 100)}%`
        bar.appendChild(fill)

        const count = document.createElement('span')
        count.className = 'rank-count'
        count.textContent = numberFmt(row.count)

        item.append(name, bar, count)
        return item
      }),
    )
  }

  renderMembers(Array.isArray(data?.topMembers) ? data.topMembers : [])
}

function initials(value) {
  const text = String(value || '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
  if (!text) return '?'

  const parts = text.split(/\s+/).slice(0, 2)
  const letters = parts.map((part) => [...part][0]).filter(Boolean)
  return letters.length ? letters.join('').toUpperCase() : '?'
}

function renderMembers(rows) {
  const container = $('#top-members')
  if (!rows.length) {
    container.replaceChildren(emptyState('Aún no hay actividad de miembros.'))
    return
  }

  container.replaceChildren(
    ...rows.map((row) => {
      const box = document.createElement('div')
      box.className = 'member'

      const avatar = document.createElement('span')
      avatar.className = 'member-avatar'
      avatar.textContent = initials(row.nickname || row.jid)

      const info = document.createElement('div')
      info.className = 'member-info'
      const name = document.createElement('strong')
      name.textContent = row.nickname || String(row.jid || '').split('@')[0] || 'Usuario'
      const jid = document.createElement('span')
      jid.textContent = row.jid || '—'
      info.append(name, jid)

      const count = document.createElement('span')
      count.className = 'member-count'
      count.textContent = `${numberFmt(row.messages)} msgs`

      box.append(avatar, info, count)
      return box
    }),
  )
}

function optionNode(value, label) {
  const node = document.createElement('option')
  node.value = value
  node.textContent = label
  return node
}

function renderGroupOptions(groups) {
  const key = groups.map((group) => `${group.jid}|${group.subject}`).join('\n')
  if (key === groupOptionsKey) return
  groupOptionsKey = key

  const select = $('#send-group')
  const selected = select.value
  const typed = $('#send-jid').value.trim()

  select.replaceChildren(optionNode('', 'Elegir grupo…'))
  for (const group of groups) {
    select.appendChild(optionNode(group.jid, `${group.subject} · ${group.jid}`))
  }

  const candidate = selected || typed
  select.value = groups.some((group) => group.jid === candidate) ? candidate : ''
}

function renderGroups(data) {
  const groups = Array.isArray(data?.groups) ? data.groups : []
  const primary = data?.primaryGroup || null
  const total = Number(data?.groupsTotal ?? groups.length) || 0

  setText('#stat-group', primary?.subject || '—')
  setText('#kpi-group-members', primary ? numberFmt(primary.members) : '0')
  pill('#stat-groups', total ? `${numberFmt(total)} ${total === 1 ? 'grupo' : 'grupos'}` : 'sin grupos', '')

  const trend = $('#kpi-group-trend')
  if (trend) {
    trend.textContent = total ? `${total} ${total === 1 ? 'grupo' : 'grupos'}` : 'del grupo'
    trend.className = 'trend violet'
  }
  renderGroupOptions(groups)
}

function pollBreakdown(poll) {
  if (Array.isArray(poll?.votes) && poll.votes.length) return poll.votes
  return (Array.isArray(poll?.options) ? poll.options : []).map((option, index) => ({
    index,
    option,
    count: 0,
    voters: [],
  }))
}

function renderPolls(payload, target = '#polls-list', { options = true, limit = 0 } = {}) {
  let polls = Array.isArray(payload) ? payload : payload?.polls || []
  if (limit > 0) polls = polls.slice(0, limit)
  const container = $(target)
  if (!container) return

  if (!polls.length) {
    container.replaceChildren(emptyState('No hay encuestas abiertas.'))
    return
  }

  container.replaceChildren(
    ...polls.map((poll) => {
      const box = document.createElement('article')
      box.className = 'poll'
      const expired = Number(poll.closesAt) <= Date.now()
      const rows = pollBreakdown(poll)
      const totalVotes = Number.isFinite(Number(poll.totalVotes))
        ? Number(poll.totalVotes)
        : rows.reduce((sum, row) => sum + (Number(row.count) || 0), 0)

      const main = document.createElement('div')
      main.className = 'poll-main'
      const question = document.createElement('p')
      question.className = 'poll-question'
      question.textContent = poll.question || `Encuesta #${poll.id}`
      const meta = document.createElement('span')
      meta.className = 'poll-meta'
      meta.textContent = `${poll.chat || 'chat'} · cierra ${formatDate(poll.closesAt)}`
      main.append(question, meta)

      if (options && rows.length) {
        const list = document.createElement('div')
        list.className = 'poll-options'
        for (const row of rows) {
          const item = document.createElement('div')
          item.className = 'poll-option-row'

          const label = document.createElement('span')
          label.className = 'poll-option-label'
          label.textContent = `${row.option ?? poll.options?.[row.index] ?? `Opción ${row.index + 1}`} · ${Number(row.count) || 0}`

          const voters = document.createElement('span')
          voters.className = 'poll-option-voters'
          const names = (row.voters || []).map((voter) => voter?.name).filter(Boolean)
          voters.textContent = names.length ? names.join(', ') : 'sin votos'
          voters.title = (row.voters || []).map((voter) => voter?.jid).filter(Boolean).join(', ')

          item.append(label, voters)

          list.appendChild(item)
        }
        main.appendChild(list)
      }

      const side = document.createElement('div')
      side.className = 'poll-side'
      const count = document.createElement('span')
      count.className = 'poll-count'
      count.textContent = `${totalVotes} voto${totalVotes === 1 ? '' : 's'} · ${rows.length} opciones`
      const status = document.createElement('span')
      status.className = `pill ${expired ? 'bad' : 'ok'}`
      status.textContent = expired ? 'Vencida' : 'Activa'
      side.append(count, status)

      box.append(main, side)
      return box
    }),
  )
}

function toolIcon(name) {
  const key = String(name || '').toLowerCase()
  const icons = [
    [/(sticker|figu|emoji)/, '🎨'],
    [/(audio|tts|voz|voice)/, '🎧'],
    [/(foto|image|imagen|img)/, '🖼️'],
    [/(video|tiktok|youtube|yt)/, '🎬'],
    [/(ia|ai|chat|gpt|gemini)/, '🧠'],
    [/(poll|encuesta)/, '📊'],
    [/(moder|ban|kick|warn)/, '🛡️'],
    [/(tradu|translate)/, '🌐'],
    [/(resumen|summary)/, '📝'],
    [/(memoria|memory)/, '💾'],
    [/(buscar|search|google)/, '🔎'],
    [/(qr)/, '🔳'],
    [/(ocr)/, '🔤'],
  ]
  const found = icons.find(([re]) => re.test(key))
  return found ? found[1] : '◆'
}

function renderTools() {
  const container = $('#tools-list')
  const query = toolsQuery.trim().toLowerCase()
  const filtered = toolsCache.filter((tool) => {
    if (toolsCategory === 'ai' && !tool.ai) return false
    if (toolsCategory === 'cmd' && tool.ai) return false
    if (!query) return true
    return `${tool.name} ${tool.description} ${tool.usage}`.toLowerCase().includes(query)
  })

  setText('#tools-count', `${filtered.length} de ${toolsCache.length} herramientas`)

  if (!filtered.length) {
    container.replaceChildren(emptyState('Ninguna herramienta coincide con el filtro.'))
    return
  }

  container.replaceChildren(
    ...filtered.map((tool) => {
      const card = document.createElement('article')
      card.className = 'tool'

      const icon = document.createElement('span')
      icon.className = 'tool-icon'
      icon.textContent = toolIcon(tool.name)

      const body = document.createElement('div')
      body.className = 'tool-body'
      const name = document.createElement('strong')
      name.textContent = `.${tool.name}`
      const desc = document.createElement('p')
      desc.textContent = tool.description || tool.usage || 'Sin descripción.'
      body.append(name, desc)

      const badge = document.createElement('span')
      badge.className = `tool-badge${tool.ai ? ' ai' : ''}`
      badge.textContent = tool.ai ? 'IA' : 'CMD'

      card.append(icon, body, badge)
      return card
    }),
  )
}

function fillAiForm(ai) {
  const value = (key) => (ai?.[key] == null ? '' : String(ai[key]))
  $('#ai-enabled').checked = ai?.enabled !== false
  setModel(value('model') || 'gemini-2.5-flash')
  $('#ai-temperature').value = value('temperature') || '0.3'
  $('#ai-temperature-out').textContent = $('#ai-temperature').value
  $('#ai-max-tokens').value = value('maxCompletionTokens') || '300'
  $('#ai-max-reply').value = value('maxReplyChars') || '600'
  $('#ai-memory-turns').value = value('memoryTurns') || '8'
  $('#ai-history-max-chars').value = value('historyMaxChars') || '4000'
  $('#ai-max-input').value = value('maxInputChars') || '2000'
  $('#ai-daily').value = value('dailyPerUser') || '20'
  $('#ai-websearch').checked = ai?.webSearch !== false
}

function setModel(value) {
  const select = $('#ai-model')
  if (!value) return
  if (![...select.options].some((option) => option.value === value)) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = value
    select.appendChild(option)
  }
  select.value = value
}

async function saveAiConfig(event) {
  event.preventDefault()
  const body = {
    enabled: $('#ai-enabled').checked,
    model: $('#ai-model').value.trim(),
    temperature: Number($('#ai-temperature').value),
    maxCompletionTokens: Number($('#ai-max-tokens').value),
    maxReplyChars: Number($('#ai-max-reply').value),
    memoryTurns: Number($('#ai-memory-turns').value),
    historyMaxChars: Number($('#ai-history-max-chars').value),
    maxInputChars: Number($('#ai-max-input').value),
    dailyPerUser: Number($('#ai-daily').value),
    webSearch: $('#ai-websearch').checked,
  }
  const result = await postJson('/api/ai/config', body)
  toast('Parámetros de IA guardados', 'ok')
  if (result?.ai) fillAiForm(result.ai)
}

async function savePermissions(event) {
  event.preventDefault()
  const result = await postJson('/api/permissions', {
    allowSend: $('#perm-send').checked,
    allowCommands: $('#perm-commands').checked,
    allowPause: $('#perm-pause').checked,
  })
  toast('Permisos actualizados', 'ok')
  if (result?.ok) await refresh().catch(() => {})
}

function renderChannelCommands(commands) {
  const container = $('#channel-commands')
  if (!container) return

  const names = Object.keys(commands || {})
  const order = ['s', 'ss', 'write', 'tiktok']
  names.sort((a, b) => {
    const ia = order.indexOf(a)
    const ib = order.indexOf(b)
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1
      if (ib === -1) return -1
      return ia - ib
    }
    return a.localeCompare(b, 'es')
  })

  channelCommandNames = names
  container.textContent = ''

  for (const name of names) {
    const options = commands[name] || {}
    const row = document.createElement('div')
    row.className = 'channel-row'

    const label = document.createElement('span')
    label.className = 'channel-command'
    const strong = document.createElement('strong')
    strong.textContent = `.${name}`
    label.append(strong)

    const tag = document.createElement('input')
    tag.id = `channel-${name}-tag`
    tag.className = 'switch'
    tag.type = 'checkbox'
    tag.checked = options.tag !== false
    tag.setAttribute('aria-label', `Etiqueta Reenviado en .${name}`)

    const mirror = document.createElement('input')
    mirror.id = `channel-${name}-mirror`
    mirror.className = 'switch'
    mirror.type = 'checkbox'
    mirror.checked = options.mirror === true
    mirror.setAttribute('aria-label', `Copiar al canal desde .${name}`)

    row.append(label, tag, mirror)
    container.append(row)
  }
}

function fillChannelForm(channel) {
  renderChannelCommands(channel?.commands || {})
  const tagAll = $('#channel-tag-all')
  if (tagAll) tagAll.checked = channel?.tagAll !== false

  const status = $('#channel-status')
  if (status) {
    if (channel?.enabled) {
      status.textContent = channel.name ? `Activo: ${channel.name}` : 'Canal activo'
    } else {
      status.textContent = 'Inactivo (revisa CHANNEL_* en .env)'
    }
  }
}

async function saveChannelConfig(event) {
  event.preventDefault()
  const commands = {}
  for (const name of channelCommandNames) {
    commands[name] = {
      tag: $(`#channel-${name}-tag`).checked,
      mirror: $(`#channel-${name}-mirror`).checked,
    }
  }
  const result = await postJson('/api/channel/config', {
    tagAll: $('#channel-tag-all').checked,
    commands,
  })
  toast('Canal actualizado', 'ok')
  if (result?.channel) fillChannelForm(result.channel)
}

function logLine(entry) {
  const line = typeof entry === 'string' ? entry : String(entry?.line ?? '')
  const level = typeof entry === 'string' ? 'log' : String(entry?.level || 'log')
  const time = typeof entry === 'string' ? '' : entry?.time

  const row = document.createElement('div')
  row.className = `log-line level-${level}`

  const stamp = document.createElement('span')
  stamp.className = 'log-time'
  stamp.textContent = formatTime(time)

  const tag = document.createElement('span')
  tag.className = 'log-level'
  tag.textContent = level.slice(0, 4).toUpperCase()

  const text = document.createElement('span')
  text.className = 'log-text'
  text.textContent = line

  row.append(stamp, tag, text)
  return row
}

function matchesLogFilter(entry) {
  const query = $('#log-filter').value.trim().toLowerCase()
  if (!query) return true
  const line = typeof entry === 'string' ? entry : String(entry?.line ?? '')
  const level = typeof entry === 'string' ? 'log' : String(entry?.level || 'log')
  return `${level} ${line}`.toLowerCase().includes(query)
}

function scrollLogs() {
  if ($('#log-autoscroll').checked) {
    const logs = $('#logs')
    logs.scrollTop = logs.scrollHeight
  }
}

function renderLogs() {
  const visible = logEntries.filter(matchesLogFilter)
  $('#logs').replaceChildren(...visible.map(logLine))
  scrollLogs()
}

function appendLog(entry) {
  logEntries.push(entry)
  while (logEntries.length > MAX_LOG_LINES) logEntries.shift()

  if (!matchesLogFilter(entry)) return
  const logs = $('#logs')
  logs.appendChild(logLine(entry))
  while (logs.childElementCount > MAX_LOG_LINES) logs.firstElementChild.remove()
  scrollLogs()
}

function connectWs() {
  if (!authorized || !token) return
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const url = `${protocol}//${location.host}/ws?token=${encodeURIComponent(token)}`

  try {
    ws = new WebSocket(url)
  } catch (error) {
    pill('#ws-state', 'error', 'bad')
    toast(`No pude abrir logs: ${error.message}`, 'error')
    return
  }

  pill('#ws-state', 'conectando', 'warn')
  ws.onopen = () => pill('#ws-state', 'en vivo', 'ok')

  ws.onmessage = (event) => {
    let payload
    try {
      payload = JSON.parse(event.data)
    } catch {
      return
    }
    if (payload.type === 'history' && Array.isArray(payload.lines)) {
      logEntries = payload.lines.slice(-MAX_LOG_LINES)
      renderLogs()
    } else if (payload.type === 'log' && payload.line) {
      appendLog(payload.line)
    } else if (payload.type === 'health' && payload.data) {
      renderStatus(payload.data)
    } else if (payload.type === 'stats' && payload.data) {
      renderStats(payload.data)
    }
  }

  ws.onclose = () => {
    ws = null
    if (!authorized) return
    pill('#ws-state', 'desconectado', 'bad')
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(connectWs, 2500)
  }

  ws.onerror = () => {
    // onclose se encarga de reconectar.
  }
}

async function refreshLists() {
  const [polls] = await Promise.allSettled([apiJson('/api/polls')])
  const value = polls.status === 'fulfilled' ? polls.value : []
  renderPolls(value, '#polls-list')
  renderPolls(value, '#polls-summary', { limit: 5 })
}

async function refresh() {
  const [status, stats, tools] = await Promise.allSettled([
    apiJson('/api/state'),
    apiJson('/api/stats'),
    apiJson('/api/tools'),
  ])
  if (status.status === 'fulfilled') {
    renderStatus(status.value)
    renderGroups(status.value)
    if (status.value.ai) fillAiForm(status.value.ai)
    if (status.value.channel) fillChannelForm(status.value.channel)
  }
  if (stats.status === 'fulfilled') renderStats(stats.value)
  if (tools.status === 'fulfilled') {
    toolsCache = Array.isArray(tools.value?.tools) ? tools.value.tools : []
    renderTools()
  }
  await refreshLists()
  connectWs()
}

async function setEvil(enabled) {
  if (enabled === evil) return
  try {
    const result = await postJson('/api/evil', { enabled })
    if (!result?.ok) return
    evil = Boolean(result.evil)
    syncMode()
    pill('#stat-evil', evil ? 'Evil' : 'Normal', evil ? 'violet' : '')
    toast(evil ? 'Modo Evil activado' : 'Modo Normal activado', 'ok')
  } catch {
    // apiFetch ya mostró el error.
  }
}

function bindEvents() {
  $('#token-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const value = $('#token-input').value.trim()
    if (!value) return
    token = value
    localStorage.setItem(TOKEN_KEY, token)
    $('#token-input').value = ''
    hideGate()
    refresh().catch(() => {})
  })

  for (const item of document.querySelectorAll('.nav-item')) {
    item.addEventListener('click', () => setTab(item.dataset.tab))
  }

  $('#btn-qr').addEventListener('click', async () => {
    try {
      const response = await apiFetch('/api/qr')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const image = $('#qr-img')
      if (image.dataset.url) URL.revokeObjectURL(image.dataset.url)
      image.src = url
      image.dataset.url = url
      $('#qr-modal').hidden = false
    } catch {
      // apiFetch ya mostró el error.
    }
  })

  $('#qr-close').addEventListener('click', () => {
    $('#qr-modal').hidden = true
  })

  $('#btn-clear-logs').addEventListener('click', () => {
    logEntries = []
    $('#logs').replaceChildren()
  })

  $('#log-filter').addEventListener('input', renderLogs)

  $('#btn-refresh').addEventListener('click', () => {
    refreshLists().catch(() => {})
  })

  $('#send-group').addEventListener('change', (event) => {
    if (event.target.value) $('#send-jid').value = event.target.value
  })

  $('#send-jid').addEventListener('input', (event) => {
    const value = event.target.value.trim()
    const select = $('#send-group')
    const match = [...select.options].some((option) => option.value && option.value === value)
    select.value = match ? value : ''
  })

  $('#send-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    try {
      const result = await postJson('/api/send', {
        jid: $('#send-jid').value.trim(),
        text: $('#send-text').value,
      })
      if (result?.ok) {
        toast('Mensaje enviado', 'ok')
        $('#send-text').value = ''
      }
    } catch {
      // apiFetch ya mostró el error.
    }
  })

  $('#command-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    try {
      const result = await postJson('/api/command', {
        jid: $('#cmd-jid').value.trim(),
        command: $('#cmd-name').value.trim(),
        argsText: $('#cmd-args').value,
      })
      if (result?.ok) toast('Comando enviado', 'ok')
    } catch {
      // apiFetch ya mostró el error.
    }
  })

  $('#btn-pause').addEventListener('click', async () => {
    try {
      const result = await postJson('/api/pause', { paused: !paused })
      if (result?.ok) {
        paused = Boolean(result.paused)
        syncPause()
        toast(paused ? 'Bot pausado' : 'Bot reanudado', 'ok')
      }
    } catch {
      // apiFetch ya mostró el error.
    }
  })

  $('#mode-normal').addEventListener('click', () => setEvil(false))
  $('#mode-evil').addEventListener('click', () => setEvil(true))

  $('#btn-theme').addEventListener('click', toggleTheme)

  $('#ai-temperature').addEventListener('input', (event) => {
    $('#ai-temperature-out').textContent = event.target.value
  })

  $('#ai-form').addEventListener('submit', (event) => {
    event.preventDefault()
    saveAiConfig(event).catch(() => {
      // apiFetch ya mostró el error.
    })
  })

  $('#permissions-form').addEventListener('submit', (event) => {
    event.preventDefault()
    savePermissions(event).catch(() => {
      // apiFetch ya mostró el error.
    })
  })

  $('#channel-form').addEventListener('submit', (event) => {
    event.preventDefault()
    saveChannelConfig(event).catch(() => {
      // apiFetch ya mostró el error.
    })
  })

  $('#tools-filter').addEventListener('input', (event) => {
    toolsQuery = event.target.value
    renderTools()
  })

  for (const chip of document.querySelectorAll('#tools-chips .chip')) {
    chip.addEventListener('click', () => {
      toolsCategory = chip.dataset.category
      for (const other of document.querySelectorAll('#tools-chips .chip')) {
        other.classList.toggle('active', other === chip)
      }
      renderTools()
    })
  }
}

function start() {
  bindEvents()
  applyTheme()
  for (const model of MODELS) setModel(model)
  setModel('gemini-2.5-flash')
  setTab('resumen')

  if (!token) {
    showGate()
    return
  }
  hideGate()
  refresh().catch(() => {})
  setInterval(() => {
    // Sin pestaña visible o con una peticion en curso no se vuelve a consultar.
    if (!authorized || document.hidden || statePolling) return
    statePolling = true
    Promise.allSettled([apiJson('/api/state'), apiJson('/api/stats')])
      .then(([status, stats]) => {
        if (status.status === 'fulfilled') {
          renderStatus(status.value)
          renderGroups(status.value)
        }
        if (stats.status === 'fulfilled') renderStats(stats.value)
      })
      .finally(() => {
        statePolling = false
      })
  }, STATE_POLL_MS)
}

start()
