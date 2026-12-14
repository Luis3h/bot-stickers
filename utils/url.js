import config from '../config.js'

const PRIVATE_V4 =
  /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/
const PRIVATE_V6 = /^(?:localhost|\[?::1\]?|\[?fd[0-9a-f]{2}:|\[?fe80:)/i

function isIpLiteral(hostname) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')
}

export function parseDownloadUrl(value) {
  let url
  try {
    url = new URL(String(value || '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return url
}

export function isAllowedDownloadUrl(value) {
  const url = parseDownloadUrl(value)
  if (!url) return false
  if (url.username || url.password) return false
  if (url.port && url.port !== '80' && url.port !== '443') return false

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIpLiteral(host) && (PRIVATE_V4.test(host) || PRIVATE_V6.test(host))) return false
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false

  const allowed = (config.security?.allowedDownloadHosts || []).map((h) => String(h).toLowerCase())
  return allowed.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

export function assertAllowedDownloadUrl(value) {
  if (!isAllowedDownloadUrl(value)) {
    const error = new Error('El enlace no es de un sitio permitido.')
    error.code = 'BAD_URL'
    throw error
  }
  return parseDownloadUrl(value).toString()
}

// Para respuestas de APIs (tikwm): valida antes de hacer fetch del media.
export function assertAllowedMediaUrl(value) {
  const url = parseDownloadUrl(value)
  if (!url) {
    const error = new Error('El servicio devolvió un enlace inválido.')
    error.code = 'BAD_URL'
    throw error
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (url.username || url.password) throw Object.assign(new Error('Enlace inválido.'), { code: 'BAD_URL' })
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw Object.assign(new Error('Enlace inválido.'), { code: 'BAD_URL' })
  }
  if (isIpLiteral(host) && (PRIVATE_V4.test(host) || PRIVATE_V6.test(host))) {
    throw Object.assign(new Error('Enlace inválido.'), { code: 'BAD_URL' })
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw Object.assign(new Error('Enlace inválido.'), { code: 'BAD_URL' })
  }
  return url.toString()
}
