import config from '../config.js'

const cache = new Map()

function normalize(item) {
  if (!item || typeof item !== 'object') return null
  const url = String(item.url || item.link || '').trim()
  const title = String(item.title || item.name || '').trim()
  if (!url || !title) return null
  return {
    title: title.slice(0, 200),
    url,
    snippet: String(item.content || item.description || item.snippet || '').slice(0, 500),
  }
}

function dedupe(items, max) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    const value = normalize(item)
    if (!value) continue
    let key = value.url
    try {
      const url = new URL(value.url)
      key = `${url.hostname}${url.pathname}`.replace(/\/$/, '')
    } catch {
    }
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
    if (out.length >= max) break
  }
  return out
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(config.search?.timeoutMs || 8000),
  })
  if (!response.ok) throw new Error(`Buscador respondio ${response.status}`)
  return response.json()
}

async function searchTavily(query, max) {
  const key = process.env[config.search?.tavilyKeyEnv || 'TAVILY_API_KEY']
  if (!key) return null
  const data = await fetchJson('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ api_key: key, query, max_results: max, search_depth: 'basic' }),
  })
  return dedupe(data.results || [], max)
}

async function searchBrave(query, max) {
  const key = process.env[config.search?.braveKeyEnv || 'BRAVE_API_KEY']
  if (!key) return null
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', query)
  url.searchParams.set('count', String(Math.min(max, 20)))
  const data = await fetchJson(url, { headers: { 'X-Subscription-Token': key, accept: 'application/json' } })
  return dedupe(data.web?.results || [], max)
}

async function searchDuckDuckGo(query, max) {
  const url = new URL('https://html.duckduckgo.com/html/')
  url.searchParams.set('q', query)
  const response = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    signal: AbortSignal.timeout(config.search?.timeoutMs || 8000),
  })
  if (!response.ok) throw new Error(`DuckDuckGo respondio ${response.status}`)
  const html = await response.text()
  const results = []
  const re =
    /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/gi
  let match
  const decode = (value) =>
    String(value || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim()

  while ((match = re.exec(html)) && results.length < max) {
    let href = decode(match[1])
    if (href.includes('uddg=')) {
      try {
        href = new URL(href).searchParams.get('uddg') || href
      } catch {
      }
    }
    results.push({ url: href, title: decode(match[2]), snippet: decode(match[3]) })
  }
  return dedupe(results, max)
}

export async function searchWeb(rawQuery) {
  const query = String(rawQuery || '').trim().slice(0, 300)
  if (!query) return []

  const max = Math.max(1, Number(config.search?.maxResults) || 5)
  const key = query.toLowerCase()
  const cached = cache.get(key)
  const ttl = Number(config.search?.cacheMs) || 10 * 60 * 1000
  if (cached && Date.now() - cached.at < ttl) return cached.results

  const providers = [searchTavily, searchBrave, searchDuckDuckGo]
  let results = []
  const errors = []

  for (const provider of providers) {
    try {
      const found = await provider(query, max)
      if (found && found.length) {
        results = found
        break
      }
    } catch (error) {
      errors.push(error.message)
    }
  }

  const entry = { at: Date.now(), results }
  cache.set(key, entry)
  if (cache.size > 100) cache.delete(cache.keys().next().value)

  if (!results.length && errors.length) {
    console.log(`[WARN] Busqueda sin resultados: ${errors.slice(0, 2).join('; ')}`)
  }
  return results
}

export function formatSearchResults(results) {
  if (!results?.length) return 'No encontré resultados.'
  return results
    .map((item, index) => `${index + 1}. *${item.title}*\n   ${item.url}${item.snippet ? `\n   ${item.snippet}` : ''}`)
    .join('\n\n')
}

export function clearSearchCache() {
  cache.clear()
}
