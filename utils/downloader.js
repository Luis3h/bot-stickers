import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import config from '../config.js'
import { perfTool } from './perf.js'
import { removeTempDir } from './temp.js'
import { assertAllowedDownloadUrl, parseDownloadUrl } from './url.js'
import { downloadYouTubeVideo, extractYouTubeUrl } from './youtube.js'
import { downloadTikTokVideo, extractTikTokUrl } from './tiktok.js'

const execFileAsync = promisify(execFile)

const DOWNLOAD_TIMEOUT = 300000
const PAGE_TIMEOUT = 30000
const API_TIMEOUT = 10000
const PIN_INSPECT_TIMEOUT = 10000
const IMAGE_TIMEOUT = 60000
const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024
const MAX_STICKER_SOURCE_BYTES = 64 * 1024 * 1024
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MAX_PAGE_BYTES = 4 * 1024 * 1024
const MAX_FILES = 5
// Un carrusel puede traer decenas de slides; no se piden todos los metadatos.
const MAX_PLAYLIST_ITEMS = 10
const MAX_REDIRECTS = 5
const FRAGMENT_CONCURRENCY = 4
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'mov', 'm4v'])
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
const AUDIO_EXTENSIONS = new Set(['m4a', 'mp3', 'opus', 'ogg', 'wav', 'aac'])

// Plataformas atendidas por yt-dlp en este modulo. YouTube y TikTok siguen con
// sus propios modulos (tienen formatos, fallbacks y normalizacion de URL).
const SITES = [
  { site: 'Pinterest', key: 'pinterest', hosts: ['pinterest.com', 'pin.it'] },
  { site: 'Facebook', key: 'facebook', hosts: ['facebook.com', 'fb.watch'] },
  // --ies twitter evita que un post con enlace externo descargue el video de la
  // pagina enlazada en vez del video del propio post.
  { site: 'X', key: 'x', hosts: ['x.com', 'twitter.com'], ies: 'twitter' },
  { site: 'Instagram', key: 'instagram', hosts: ['instagram.com', 'instagr.am'] },
]

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function tooLargeError() {
  return codedError('TOO_LARGE', 'El archivo supera el limite de tamano.')
}

function siteForHost(hostname) {
  const host = String(hostname || '').toLowerCase()

  return (
    SITES.find((entry) =>
      entry.hosts.some((domain) => host === domain || host.endsWith(`.${domain}`)),
    ) || null
  )
}

function cleanToken(token) {
  return String(token || '')
    .replace(/^[<(]+/, '')
    .replace(/[>)!.,;:'"]+$/, '')
}

// Reconoce el primer enlace soportado en el texto. Devuelve la URL ya
// normalizada para YouTube/TikTok y tal cual para el resto.
export function extractDownloadUrl(text) {
  const value = String(text ?? '').trim()
  if (!value) return null

  const youtube = extractYouTubeUrl(value)
  if (youtube) return { site: 'YouTube', url: youtube }

  const tiktok = extractTikTokUrl(value)
  if (tiktok) return { site: 'TikTok', url: tiktok }

  for (const token of value.split(/\s+/)) {
    const cleaned = cleanToken(token)
    const url = parseDownloadUrl(cleaned)
    if (!url) continue

    const site = siteForHost(url.hostname)
    if (site) return { site: site.site, url: cleaned }
  }

  return null
}

function kindForExtension(ext) {
  if (VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio'
  return 'file'
}

function bufferFile(buffer, ext) {
  return {
    buffer,
    ext,
    kind: kindForExtension(ext),
    bytes: buffer.length,
  }
}

// Lee lo descargado por yt-dlp en orden de escritura (los slides de un carrusel
// se bajan en orden) y respeta el tope por archivo y el tope total.
function readDownloadedFiles(dir, maxBytes) {
  const entries = fs
    .readdirSync(dir)
    .filter((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'))
    .map((name) => {
      const filePath = path.join(dir, name)
      const stat = fs.statSync(filePath)
      return { name, filePath, size: stat.size, mtimeMs: stat.mtimeMs }
    })
    .filter((entry) => entry.size > 0)
    .sort((a, b) => a.mtimeMs - b.mtimeMs)

  const files = []
  let total = 0

  for (const entry of entries) {
    if (entry.size > maxBytes) continue
    if (total + entry.size > maxBytes) break

    const ext = path.extname(entry.name).slice(1).toLowerCase()
    files.push({
      buffer: fs.readFileSync(entry.filePath),
      ext,
      kind: kindForExtension(ext),
      bytes: entry.size,
    })
    total += entry.size
  }

  return files
}

function mapYtDlpError(failure) {
  const message = String(failure?.stderr || failure?.message || '')

  if (/max-filesize|larger than max/i.test(message)) {
    return codedError('TOO_LARGE', 'El archivo supera el limite de tamano.')
  }

  if (/login required|requires authentication|sign in|HTTP Error 403|Forbidden|cookies/i.test(message)) {
    return codedError('NEEDS_LOGIN', 'El enlace pide iniciar sesion o cookies.')
  }

  if (/timed out|timeout/i.test(message)) {
    return codedError('TIMEOUT', 'La descarga tardo demasiado.')
  }

  if (/No video formats found|No video could be found|No suitable extractor|Unsupported URL/i.test(message)) {
    return codedError('NO_MEDIA', 'El enlace no contiene media descargable.')
  }

  const firstLine = message.split(/\r?\n/).find((line) => line.trim())
  return codedError('DOWNLOAD_FAILED', firstLine || 'No pude descargar el enlace.')
}

async function downloadWithYtDlp(url, site, { maxBytes, maxFiles, maxHeight = 0 }) {
  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, `${site.key}-`))

  try {
    // En .ss el sticker final es de 512 px: bajar 1080p solo gasta tiempo y
    // ancho de banda. .dl sigue pidiendo la mejor calidad disponible.
    const format = maxHeight
      ? `bv*[height<=${maxHeight}]+ba/b[height<=${maxHeight}]/b`
      : 'b[ext=mp4]/b'

    const args = [
      '--no-warnings',
      '--no-progress',
      '--ignore-errors',
      '--no-cookies',
      '--socket-timeout',
      '30',
      '--retries',
      '3',
      '--concurrent-fragments',
      String(FRAGMENT_CONCURRENCY),
      '--max-filesize',
      String(maxBytes),
      '--max-downloads',
      String(maxFiles),
      '--playlist-items',
      `1:${MAX_PLAYLIST_ITEMS}`,
      '-f',
      format,
      '-o',
      path.join(dir, '%(id)s.%(ext)s'),
    ]

    // Pinterest suele reintentar extracciones que ya sabemos que fallan (403):
    // un solo reintento evita sumar minutos al timeout.
    if (site.key === 'pinterest') args.push('--extractor-retries', '1')
    if (site.ies) args.push('--ies', site.ies)
    args.push('--', url)

    let failure = null
    try {
      await perfTool('yt-dlp', args, { site: site.site, outputDir: dir }, () =>
        execFileAsync(config.ytDlpPath, args, {
          timeout: DOWNLOAD_TIMEOUT,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        }),
      )
    } catch (error) {
      // --ignore-errors devuelve codigo distinto de cero aunque algunos slides
      // se hayan bajado: la carpeta decide si hubo algo util.
      failure = error
    }

    const files = readDownloadedFiles(dir, maxBytes)
    if (!files.length) throw mapYtDlpError(failure)

    return { site: site.site, files }
  } finally {
    removeTempDir(dir)
  }
}

// Sigue redirecciones a mano para validar CADA salto: con redirect:'follow' un
// enlace permitido (pin.it) podria terminar en localhost sin que lo veamos.
async function fetchChecked(value, { headers = {}, timeout = PAGE_TIMEOUT } = {}) {
  let current = assertAllowedDownloadUrl(value)

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    })

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw codedError('DOWNLOAD_FAILED', 'La redireccion no trae destino.')
      current = assertAllowedDownloadUrl(new URL(location, current).toString())
      continue
    }

    if (response.status === 401 || response.status === 403) {
      throw codedError('NEEDS_LOGIN', 'El sitio pide iniciar sesion o cookies.')
    }

    if (response.status === 404 || response.status === 410) {
      throw codedError('NO_MEDIA', 'El enlace no existe o ya no esta disponible.')
    }

    if (!response.ok) {
      throw codedError('DOWNLOAD_FAILED', `El sitio respondio ${response.status}.`)
    }

    return response
  }

  throw codedError('DOWNLOAD_FAILED', 'Demasiadas redirecciones.')
}

// Lee el cuerpo con tope duro: content-length puede mentir o faltar.
async function readCapped(response, maxBytes) {
  const limit = Math.max(1, Number(maxBytes) || MAX_IMAGE_BYTES)
  const declared = Number(response.headers.get('content-length') || 0)
  if (declared > limit) throw tooLargeError()

  if (!response.body) return Buffer.alloc(0)

  const reader = response.body.getReader()
  const chunks = []
  let total = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    total += value.byteLength
    if (total > limit) {
      await reader.cancel().catch(() => {})
      throw tooLargeError()
    }
    chunks.push(Buffer.from(value))
  }

  return Buffer.concat(chunks)
}

async function fetchText(url, options = {}) {
  const response = await fetchChecked(url, options)
  const buffer = await readCapped(response, options.maxBytes ?? MAX_PAGE_BYTES)
  return buffer.toString('utf8')
}

async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options)
  try {
    return JSON.parse(text)
  } catch {
    throw codedError('NO_MEDIA', 'La API devolvio una respuesta invalida.')
  }
}

// Valida con sharp que el binario sea una imagen real (no HTML de login/error)
// y devuelve el formato verdadero, no el que dice la extension o el header.
async function imageFile(buffer, fallbackExt = 'jpg') {
  if (!buffer.length) throw codedError('NO_MEDIA', 'La imagen vino vacia.')

  const head = buffer.subarray(0, 128).toString('utf8').trimStart().toLowerCase()
  if (head.startsWith('<')) {
    throw codedError('NO_MEDIA', 'El CDN devolvio HTML en vez de una imagen.')
  }

  let metadata
  try {
    metadata = await sharp(buffer).metadata()
  } catch {
    throw codedError('NO_MEDIA', 'El archivo descargado no es una imagen valida.')
  }

  if (!metadata.width || !metadata.height || metadata.format === 'svg') {
    throw codedError('NO_MEDIA', 'El archivo descargado no es una imagen valida.')
  }

  const format = String(metadata.format || '').toLowerCase()
  return {
    buffer,
    ext: format === 'jpeg' ? 'jpg' : format || fallbackExt,
    kind: 'image',
    bytes: buffer.length,
  }
}

async function fetchImage(value, { maxBytes = MAX_IMAGE_BYTES, referer } = {}) {
  const headers = {
    'user-agent': USER_AGENT,
    accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8',
  }
  if (referer) headers.referer = referer

  const response = await fetchChecked(value, { headers, timeout: IMAGE_TIMEOUT })
  const buffer = await readCapped(
    response,
    Math.min(Number(maxBytes) || MAX_IMAGE_BYTES, MAX_IMAGE_BYTES),
  )

  return imageFile(buffer)
}

const X_STATUS = /\/status(?:es)?\/(\d+)/i

function xStatusId(value) {
  try {
    return new URL(value).pathname.match(X_STATUS)?.[1] || null
  } catch {
    return null
  }
}

// FxEmbed a veces entrega la miniatura (?name=small); se pide la original.
function originalTwimgUrl(value) {
  const url = parseDownloadUrl(value)
  if (!url) return null
  if (url.hostname.toLowerCase() !== 'pbs.twimg.com') return null

  url.protocol = 'https:'
  if (url.searchParams.has('name')) url.searchParams.set('name', 'orig')
  return url.toString()
}

// FxEmbed (API publica de fxtwitter) resuelve las fotos de un tweet sin
// cookies ni cuenta. Si falla o el tweet no tiene fotos, se devuelve [] y el
// llamador sigue con yt-dlp (videos).
export async function downloadXPhotos(
  value,
  { maxBytes = MAX_DOCUMENT_BYTES, maxFiles = MAX_FILES } = {},
) {
  const id = xStatusId(value)
  if (!id) return []

  let payload
  try {
    payload = await fetchJson(`https://api.fxtwitter.com/status/${id}`, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      timeout: API_TIMEOUT,
      maxBytes: MAX_JSON_BYTES,
    })
  } catch {
    return []
  }

  const photos = Array.isArray(payload?.tweet?.media?.photos) ? payload.tweet.media.photos : []
  if (!photos.length) return []

  const files = []
  let total = 0
  let lastError = null

  for (const photo of photos) {
    if (files.length >= maxFiles) break

    const url = originalTwimgUrl(photo?.url)
    if (!url) continue

    const remaining = Math.min(maxBytes - total, MAX_IMAGE_BYTES)
    if (remaining <= 0) break

    try {
      const file = await fetchImage(url, { maxBytes: remaining, referer: 'https://x.com/' })
      files.push(file)
      total += file.bytes
    } catch (error) {
      lastError = error
    }
  }

  if (!files.length && lastError) throw lastError
  return files
}

function decodeHtmlValue(value) {
  return String(value || '')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
}

function normalizePinimgUrl(raw) {
  let value = decodeHtmlValue(raw).trim()
  if (!value) return null

  if (value.startsWith('//')) value = `https:${value}`
  else if (value.startsWith('/')) value = `https://i.pinimg.com${value}`

  const url = parseDownloadUrl(value)
  if (!url) return null

  url.protocol = 'https:'
  const host = url.hostname.toLowerCase()
  if (host !== 'pinimg.com' && !host.endsWith('.pinimg.com')) return null

  return url.toString()
}

const PINTEREST_VIDEO_JSON = /"(?:video_list|V_720P|V_480P|V_HLSV4)"/i
const PINTEREST_VIDEO_URL = /https?:\/\/[^"'\s<>]*pinimg\.com\/[^"'\s<>]*\.(?:mp4|m3u8)(?:[?"'\s<>]|$)/i
const PINTEREST_VIDEO_META = /(?:og:video|twitter:player)/i

// El HTML de un pin de video no siempre trae og:video: a veces solo el JSON
// embebido con video_list / V_720P o la URL del mp4/m3u8 en el CDN.
function hasPinterestVideo(html) {
  const text = decodeHtmlValue(html)

  return (
    PINTEREST_VIDEO_META.test(text) ||
    PINTEREST_VIDEO_URL.test(text) ||
    PINTEREST_VIDEO_JSON.test(text)
  )
}

function pinterestQuality(url) {
  if (/\/originals\//i.test(url)) return 100
  const size = url.match(/\/(\d+)x\//)
  return size ? Number(size[1]) : 0
}

// Junta candidatos del og:image y del JSON embebido; el orden final pone
// primero la imagen de mayor resolucion (originals > 1200x > 736x...).
function pinterestImageCandidates(html) {
  const text = String(html || '')
  const found = new Set()

  const add = (raw) => {
    const url = normalizePinimgUrl(raw)
    if (url) found.add(url)
  }

  for (const match of text.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    if (!/(?:property|name)=["'](?:og:image|twitter:image)["']/i.test(tag)) continue
    const content = tag.match(/content=["']([^"']+)["']/i)
    if (content) add(content[1])
  }

  for (const match of text.matchAll(/"(?:origUrl|image_orig_url|image|url)"\s*:\s*"([^"]+)"/gi)) {
    add(match[1])
  }

  for (const match of text.matchAll(/https:\/\/i\.pinimg\.com\/[^"'\\\s<>]+/gi)) {
    add(match[0])
  }

  return [...found].sort((a, b) => pinterestQuality(b) - pinterestQuality(a))
}

// Inspecciona el HTML publico una sola vez: candidatos de imagen y si la
// pagina declara video. Timeout corto porque esto corre antes que yt-dlp.
async function inspectPinterestPin(value, { timeout = PIN_INSPECT_TIMEOUT } = {}) {
  const html = await fetchText(value, {
    headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
    timeout,
    maxBytes: MAX_PAGE_BYTES,
  })

  const hasVideo = hasPinterestVideo(html)

  return {
    hasVideo,
    // La miniatura de un pin de video no es el pin: no se ofrece como imagen.
    candidates: hasVideo ? [] : pinterestImageCandidates(html),
  }
}

async function downloadPinterestCandidate(candidates, { maxBytes }) {
  let lastError = null

  for (const candidate of candidates.slice(0, 3)) {
    try {
      return await fetchImage(candidate, {
        maxBytes: Math.min(maxBytes, MAX_IMAGE_BYTES),
        referer: 'https://www.pinterest.com/',
      })
    } catch (error) {
      lastError = error
    }
  }

  throw lastError || codedError('NO_MEDIA', 'No pude descargar la imagen del pin.')
}

// Vista previa del pin por HTML, sin yt-dlp. Nunca devuelve la miniatura de un
// pin de video: si la pagina declara og:video se avisa que hace falta login.
export async function downloadPinterestImage(
  value,
  { maxBytes = MAX_DOCUMENT_BYTES } = {},
) {
  const inspection = await inspectPinterestPin(value)

  if (inspection.hasVideo) {
    throw codedError('NEEDS_LOGIN', 'El pin es un video y Pinterest pidio cookies.')
  }

  if (!inspection.candidates.length) {
    throw codedError('NO_MEDIA', 'No encontre una imagen en el pin.')
  }

  return downloadPinterestCandidate(inspection.candidates, { maxBytes })
}

// Punto unico de descarga: .ss lo usa para enlaces de plataformas nuevas y .dl
// para todas. YouTube y TikTok delegan en sus modulos de siempre.
export async function downloadMedia(
  url,
  { maxBytes = MAX_DOCUMENT_BYTES, maxFiles = MAX_FILES, maxHeight = 0 } = {},
) {
  const byteLimit = Math.max(1, Math.min(Number(maxBytes) || MAX_DOCUMENT_BYTES, MAX_DOCUMENT_BYTES))
  const fileLimit = Math.max(1, Math.min(Number(maxFiles) || MAX_FILES, MAX_FILES))
  const heightLimit = Math.max(0, Number(maxHeight) || 0)

  const youtube = extractYouTubeUrl(url)
  if (youtube) {
    const buffer = await downloadYouTubeVideo(youtube)
    return { site: 'YouTube', files: [bufferFile(buffer, 'mp4')] }
  }

  const tiktok = extractTikTokUrl(url)
  if (tiktok) {
    const buffer = await downloadTikTokVideo(tiktok)
    return { site: 'TikTok', files: [bufferFile(buffer, 'mp4')] }
  }

  const safeUrl = assertAllowedDownloadUrl(url)
  const site = siteForHost(new URL(safeUrl).hostname)
  if (!site) throw codedError('BAD_URL', 'El enlace no es de una plataforma soportada.')

  // X: primero FxEmbed. Si el tweet es solo fotos no se lanza yt-dlp.
  if (site.key === 'x') {
    const photos = await downloadXPhotos(safeUrl, { maxBytes: byteLimit, maxFiles: fileLimit })
    if (photos.length) return { site: site.site, files: photos }
  }

  // Pinterest: primero el HTML publico. Un pin de imagen se resuelve sin
  // yt-dlp, que en pines sin video se queda reintentando hasta el timeout.
  let pinterest = null
  if (site.key === 'pinterest') {
    try {
      pinterest = await inspectPinterestPin(safeUrl)
    } catch (error) {
      // Si el HTML redirige a un host no permitido, no se reintenta con yt-dlp.
      if (error.code === 'BAD_URL') throw error
      pinterest = null
    }

    if (pinterest && !pinterest.hasVideo && pinterest.candidates.length) {
      const image = await downloadPinterestCandidate(pinterest.candidates, {
        maxBytes: byteLimit,
      })
      return { site: site.site, files: [image] }
    }
  }

  try {
    return await downloadWithYtDlp(safeUrl, site, {
      maxBytes: byteLimit,
      maxFiles: fileLimit,
      maxHeight: heightLimit,
    })
  } catch (error) {
    if (site.key === 'pinterest') {
      // La inspeccion inicial pudo fallar por red: se reintenta una vez.
      if (!pinterest) {
        try {
          pinterest = await inspectPinterestPin(safeUrl)
        } catch {
          pinterest = null
        }
      }

      // Video confirmado: nunca se devuelve la portada. Si yt-dlp fallo, el
      // mensaje util es que Pinterest pide cookies (salvo exceso de tamano).
      if (pinterest?.hasVideo) {
        if (error.code === 'TOO_LARGE') throw error
        throw codedError(
          'NEEDS_LOGIN',
          'No pude descargar el video del pin: puede que Pinterest pida cookies.',
        )
      }

      if (
        pinterest?.candidates.length &&
        ['NEEDS_LOGIN', 'NO_MEDIA', 'TIMEOUT'].includes(error.code)
      ) {
        const image = await downloadPinterestCandidate(pinterest.candidates, {
          maxBytes: byteLimit,
        })
        return { site: site.site, files: [image] }
      }
    }

    throw error
  }
}

export { MAX_DOCUMENT_BYTES, MAX_STICKER_SOURCE_BYTES }
