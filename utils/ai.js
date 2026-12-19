import { getContentType, jidNormalizedUser, normalizeMessageContent } from '@whiskeysockets/baileys'
import config from '../config.js'
import { isOwnSent } from './outgoing.js'

export class AiError extends Error {
  constructor(message, status, retryAfterMs = null) {
    super(message)
    this.name = 'AiError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

function normalizeJid(jid) {
  const value = String(jid || '').trim()
  if (!value) return ''
  try {
    return jidNormalizedUser(value)
  } catch {
    return value
  }
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function contentOf(message) {
  if (!message) return null
  return normalizeMessageContent(message.message || message) || message.message || message
}

function contextInfoOf(message) {
  const content = contentOf(message)
  if (!content) return null
  const type = getContentType(content)
  return type ? content[type]?.contextInfo || null : null
}

function ownJids(sock) {
  const user = sock?.user || {}
  return [user.id, user.jid, user.lid, user.deviceJid]
    .filter(Boolean)
    .map(normalizeJid)
    .filter(Boolean)
}

// Si el mensaje cita (swipe reply) un mensaje mandado por el propio bot,
// cuenta como dirigido a el aunque no escriban @pixelbot.
function quotesOwnMessage(sock, message) {
  const info = contextInfoOf(message)
  if (!info) return false

  const owners = new Set(ownJids(sock))
  const participant = normalizeJid(info.participant)
  if (participant && owners.has(participant)) return true

  // Respaldo: id de un mensaje que este proceso acaba de enviar (el TTL del
  // registro es corto, pero cubre el caso tipico de responder al toque).
  return Boolean(info.stanzaId) && isOwnSent({ key: { id: info.stanzaId } })
}

function triggerNames() {
  const configured = config.ai?.triggerName
  const names = Array.isArray(configured) ? configured : [configured || 'pixelbot']
  return names.map((name) => String(name).replace(/^@/, '').trim()).filter(Boolean)
}

function triggerPattern(name) {
  // El nombre puede escribirse con espacio ("@Pixel bot"): cada letra acepta
  // espacios opcionales entre medio.
  return [...String(name)].map((char) => escapeRegex(char)).join('\\s*')
}

function hasTriggerName(text, names) {
  return names.some((name) => new RegExp(`(^|\\s)@${triggerPattern(name)}(?=$|[\\s.,!?;:])`, 'i').test(text))
}

function hasOwnMention(message, owners) {
  const mentioned = contextInfoOf(message)?.mentionedJid || []
  const ownerSet = new Set(owners)
  return mentioned.some((jid) => ownerSet.has(normalizeJid(jid)))
}

function stripTrigger(text, owners, names) {
  let out = String(text || '')
  for (const name of names) {
    out = out.replace(new RegExp(`(^|\\s)@${triggerPattern(name)}(?=$|[\\s.,!?;:])`, 'gi'), '$1')
  }
  for (const owner of owners) {
    const number = owner.split('@')[0].split(':')[0]
    if (!number) continue
    out = out.replace(new RegExp(`(^|\\s)@${escapeRegex(number)}(@[^\\s]+)?`, 'g'), '$1')
  }
  return out.replace(/\s+/g, ' ').trim()
}

export function detectAiTrigger(sock, message, text) {
  if (!config.ai?.enabled) return null
  const raw = String(text || '')
  const owners = ownJids(sock)
  const names = triggerNames()
  const viaMention = hasOwnMention(message, owners) || hasTriggerName(raw, names)
  // Responder citando un mensaje del bot tambien cuenta como hablarle, pero
  // solo si trae texto: un sticker suelto citando al bot no amerita respuesta.
  const viaQuote = !viaMention && Boolean(raw.trim()) && quotesOwnMessage(sock, message)
  if (!viaMention && !viaQuote) return null
  return {
    question: stripTrigger(raw, owners, names),
    viaMention,
    viaQuote: Boolean(viaQuote),
  }
}

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
const DEFAULT_MODEL = 'gemini-2.5-flash'
const DEFAULT_KEY_ENV = 'GEMINI_API_KEY'

function isGemini(provider) {
  if (provider?.dialect) return provider.dialect === 'gemini'
  return String(provider?.baseURL || '').includes('generativelanguage.googleapis.com')
}

// Gemini (via OpenAI-compat) no acepta 'name' en los mensajes tool y sus respuestas
// traen 'extra_content' con la firma de pensamiento, que solo Gemini entiende.
function sanitizeMessages(messages, gemini) {
  return messages.map((message) => {
    if (!message || typeof message !== 'object') return message
    const { name, extra_content, reasoning, ...rest } = message
    if (gemini) return extra_content ? { ...rest, extra_content } : rest
    return rest
  })
}

function toNumber(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function tuning(source, base) {
  const maxCompletionTokens = toNumber(
    source.maxCompletionTokens ?? source.maxTokens ?? base.maxCompletionTokens ?? base.maxTokens,
    600,
  )
  return {
    temperature: typeof source.temperature === 'number' ? source.temperature
      : (typeof base.temperature === 'number' ? base.temperature : 0.4),
    maxCompletionTokens: maxCompletionTokens || 600,
    timeoutMs: toNumber(source.timeoutMs ?? base.timeoutMs, 30000),
  }
}

function providersFrom(ai) {
  const envBase = String(process.env.OMNIROUTER_BASE_URL || process.env.OMNIROUTE_BASE_URL || '').trim()
  const envModel = String(process.env.OMNIROUTER_MODEL || process.env.OMNIROUTE_MODEL || '').trim()
  const envKeyEnv = process.env.OMNIROUTER_API_KEY ? 'OMNIROUTER_API_KEY'
    : process.env.OMNIROUTE_API_KEY ? 'OMNIROUTE_API_KEY' : ''

  const base = {
    baseURL: envBase || ai.baseURL || DEFAULT_BASE_URL,
    model: envModel || ai.model || DEFAULT_MODEL,
    apiKeyEnv: envKeyEnv || ai.apiKeyEnv || DEFAULT_KEY_ENV,
    webSearch: ai.webSearch,
    name: ai.provider || '',
    ...tuning(ai, {}),
  }

  const extra = Array.isArray(ai.providers) ? ai.providers.filter((p) => p && typeof p === 'object') : []
  if (!extra.length) return [base]

  return extra.map((p) => ({
    baseURL: p.baseURL || base.baseURL,
    model: p.model || base.model,
    apiKeyEnv: p.apiKeyEnv || base.apiKeyEnv,
    webSearch: p.webSearch ?? base.webSearch,
    name: p.name || '',
    dialect: p.dialect || '',
    ...tuning(p, base),
  }))
}

async function requestOnce(provider, messages, { customTools, toolChoice }) {
  const keyEnv = provider.apiKeyEnv || DEFAULT_KEY_ENV
  const apiKey = process.env[keyEnv]
  if (!apiKey) throw new AiError(`IA no configurada: falta ${keyEnv} en .env.`, 500)

  // Log para depuración: ver qué modelo se está usando
  console.log(`🤖 IA modelo: ${provider.model || DEFAULT_MODEL} (proveedor: ${provider.name || (isGemini(provider) ? 'gemini' : 'groq')})`)

  const baseURL = String(provider.baseURL || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const gemini = isGemini(provider)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), provider.timeoutMs || 30000)

  const body = {
    model: provider.model || DEFAULT_MODEL,
    messages: sanitizeMessages(messages, gemini),
    temperature: provider.temperature,
    stream: false,
  }

  // Gemini (OpenAI-compatible) rechaza max_tokens y max_completion_tokens a la vez.
  if (gemini) {
    body.max_tokens = provider.maxCompletionTokens
  } else {
    body.max_completion_tokens = provider.maxCompletionTokens
    body.max_tokens = provider.maxCompletionTokens
  }

  // El buscador integrado (browser_search) solo existe en Groq.
  const webSearch = provider.webSearch !== false && !gemini ? [{ type: 'browser_search' }] : []
  const tools = [...customTools, ...webSearch]
  if (tools.length) {
    body.tools = tools
    body.tool_choice = toolChoice ?? 'auto'
  }

  let response
  let raw
  try {
    response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    raw = await response.text()
  } catch (error) {
    if (error?.name === 'AbortError') throw new AiError('La IA tardo demasiado. Intenta de nuevo.', 504)
    throw new AiError('No pude contactar la IA. Revisa tu internet.', 502)
  } finally {
    clearTimeout(timeout)
  }

  if (!response.ok) {
    if (response.status === 401) throw new AiError('IA no configurada: la API key es invalida.', 401)
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after')
      const suffix = retryAfter ? ` Reintenta en ${retryAfter}s.` : ''
      throw new AiError(`Limite gratis de IA alcanzado.${suffix}`, 429, parseRetryAfterMs(retryAfter))
    }
    if (response.status === 413) throw new AiError('Tu mensaje es demasiado largo para la IA.', 413)
    throw new AiError(`La IA no pudo responder (${response.status}).`, response.status)
  }

  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new AiError('La IA devolvio una respuesta invalida.', 502)
  }

  const message = data?.choices?.[0]?.message
  if (!message || typeof message !== 'object') throw new AiError('No obtuve respuesta de la IA.', 502)
  return message
}

const DEFAULT_PROVIDER_COOLDOWN_MS = 30000
const TRANSIENT_COOLDOWN_MS = 5000

const providerCooldownUntil = new Map()
let roundRobin = 0

function parseRetryAfterMs(value) {
  if (value == null || value === '') return null
  const seconds = Number(value)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null
}

function providerKey(provider) {
  return `${provider.baseURL}|${provider.model}|${provider.apiKeyEnv}`
}

function hasApiKey(provider) {
  return Boolean(process.env[provider.apiKeyEnv || DEFAULT_KEY_ENV])
}

function orderedProviders(providers, rotate = true) {
  const n = providers.length
  if (!n) return []

  let ordered = [...providers]
  if (rotate) {
    const start = roundRobin % n
    roundRobin = (roundRobin + 1) % n
    ordered = [...providers.slice(start), ...providers.slice(0, start)]
  }

  const now = Date.now()
  const ready = ordered.filter(
    (provider) => (providerCooldownUntil.get(providerKey(provider)) || 0) <= now && hasApiKey(provider),
  )
  return ready.length ? ready : ordered
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function chatCompletionMessage(messages, overrides = {}) {
  const ai = { ...(config.ai || {}), ...overrides }
  const providersList = providersFrom(ai)
  const rotate = ai.roundRobin !== false
  const customTools = Array.isArray(overrides.tools) ? overrides.tools : []
  const toolChoice = overrides.tool_choice ?? 'auto'

  const tryOnce = async () => {
    let lastError = null
    for (const provider of orderedProviders(providersList, rotate)) {
      try {
        return await requestOnce(provider, messages, { customTools, toolChoice })
      } catch (error) {
        if (!(error instanceof AiError)) throw error
        lastError = error
        console.log(`⚠️ IA ${provider.name || provider.model} fallo (${error.status || '?'}): ${error.message}`)

        const key = providerKey(provider)
        if (error.status === 429) {
          providerCooldownUntil.set(key, Date.now() + (error.retryAfterMs || DEFAULT_PROVIDER_COOLDOWN_MS))
        } else if (error.status === 502 || error.status === 504 || error.status === 503) {
          providerCooldownUntil.set(key, Date.now() + TRANSIENT_COOLDOWN_MS)
        }
      }
    }
    return { __error: lastError }
  }

  const first = await tryOnce()
  if (!first || !first.__error) return first

  const err = first.__error
  if (err instanceof AiError && err.status === 429) {
    const waitMs = err.retryAfterMs
    if (waitMs != null && waitMs > 0 && waitMs <= 3000) {
      await sleep(waitMs)
      const second = await tryOnce()
      if (!second || !second.__error) return second
      throw second.__error
    }
  }

  throw err || new AiError('No obtuve respuesta de la IA.', 502)
}

export async function chatCompletion(messages, overrides = {}) {
  const message = await chatCompletionMessage(messages, overrides)
  const content = message.content
  if (typeof content !== 'string' || !content.trim()) throw new AiError('No obtuve respuesta de la IA.', 502)
  return content.trim()
}
