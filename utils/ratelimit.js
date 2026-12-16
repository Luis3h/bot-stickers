import config from '../config.js'

const buckets = new Map()
let checksSincePrune = 0

function pruneBuckets(now, maxAgeMs = 120000) {
  for (const [key, timestamps] of buckets.entries()) {
    const fresh = timestamps.filter((at) => now - at < maxAgeMs)
    if (fresh.length === 0) buckets.delete(key)
    else if (fresh.length !== timestamps.length) buckets.set(key, fresh)
  }
}

const HEAVY = new Set(['tiktok', 'youtube', 'yt', 'ss', 'dl'])

function limitFor(command) {
  const rules = config.security?.rateLimit || {}
  if (command === 'ia') return rules.ia || { limit: 20, windowMs: 60000 }
  if (HEAVY.has(command)) return rules.download || { limit: 3, windowMs: 60000 }
  return rules.light || { limit: 10, windowMs: 60000 }
}

function consume(key, limit, windowMs) {
  const now = Date.now()
  const timestamps = (buckets.get(key) || []).filter((at) => now - at < windowMs)

  if (timestamps.length >= limit) {
    buckets.set(key, timestamps)
    return { ok: false, retryAfterMs: Math.max(1000, windowMs - (now - timestamps[0])) }
  }

  timestamps.push(now)
  buckets.set(key, timestamps)
  return { ok: true, retryAfterMs: 0 }
}

// Dos cupos: por persona+comando y global por comando (anti-baneo del grupo).
export function checkRateLimit(command, jid) {
  if (config.security?.rateLimit?.enabled === false) return { ok: true, retryAfterMs: 0 }

  checksSincePrune += 1
  if (checksSincePrune >= 100 || buckets.size > 500) {
    checksSincePrune = 0
    pruneBuckets(Date.now())
  }

  const { limit, windowMs } = limitFor(command)
  const max = Math.max(1, Number(limit) || 1)
  const window = Math.max(1000, Number(windowMs) || 60000)

  const perUser = consume(`u:${jid || 'global'}:${command}`, max, window)
  if (!perUser.ok) return { ...perUser, scope: 'user' }

  const global = consume(`g:${command}`, Math.max(max * 2, 5), window)
  if (!global.ok) return { ...global, scope: 'global' }

  return { ok: true, retryAfterMs: 0 }
}

export function clearRateLimits() {
  buckets.clear()
}
