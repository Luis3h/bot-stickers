import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'

const execFileAsync = promisify(execFile)

const MAX_AUDIO_BYTES = 16 * 1024 * 1024
const DOWNLOAD_TIMEOUT = 300000
const AUDIO_BITRATE = '80K'
const CONCURRENT_FRAGMENTS = '2'
const AUDIO_EXTENSIONS = ['.mp3']
const THUMBNAIL_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/
const COOKIE_ARGS = new Set(['--cookies', '--cookies-from-browser'])
// YouTube degrada las sesiones con cookies (devuelve solo storyboards) y yt-dlp
// responde "Requested format is not available". En ese caso reintentamos sin cookies.
const COOKIE_FALLBACK = /Requested format is not available|The page needs to be reloaded|Sign in to confirm/i

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function buildSearchUrl(query) {
  return `https://music.youtube.com/search?q=${encodeURIComponent(query)}#songs`
}

export function extractYoutubeVideoId(text) {
  const value = String(text ?? '').trim()
  if (!value) return null

  const lower = value.toLowerCase()
  const looksLikeUrl =
    /^https?:\/\//i.test(value) ||
    lower.startsWith('youtube.com/') ||
    lower.startsWith('www.youtube.com/') ||
    lower.startsWith('m.youtube.com/') ||
    lower.startsWith('music.youtube.com/') ||
    lower.startsWith('youtu.be/')

  if (!looksLikeUrl) return null

  let url
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }

  const host = url.hostname.replace(/^www\./i, '').toLowerCase()
  const isYoutubeHost = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')
  if (!isYoutubeHost) return null

  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0]
    return VIDEO_ID_PATTERN.test(id) ? id : null
  }

  const segments = url.pathname.split('/').filter(Boolean)

  if (segments[0] === 'watch') {
    if (VIDEO_ID_PATTERN.test(segments[1] || '')) return segments[1]
    const v = url.searchParams.get('v')
    return v && VIDEO_ID_PATTERN.test(v) ? v : null
  }

  const v = url.searchParams.get('v')
  if (v && VIDEO_ID_PATTERN.test(v)) return v

  if (['shorts', 'embed', 'v', 'live'].includes(segments[0]) && VIDEO_ID_PATTERN.test(segments[1] || '')) {
    return segments[1]
  }

  return null
}

function normalizeToMusicWatch(id) {
  return `https://music.youtube.com/watch?v=${id}`
}

function isYoutubeUrl(text) {
  const value = String(text ?? '').trim()
  if (!value) return false

  const lower = value.toLowerCase()
  const candidate =
    /^https?:\/\//i.test(value) ||
    lower.startsWith('youtube.com/') ||
    lower.startsWith('www.youtube.com/') ||
    lower.startsWith('m.youtube.com/') ||
    lower.startsWith('music.youtube.com/') ||
    lower.startsWith('youtu.be/')

  if (!candidate) return false

  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()
    return host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')
  } catch {
    return false
  }
}

function resolveTarget(input) {
  const text = String(input ?? '').trim()
  const id = extractYoutubeVideoId(text)

  if (id) return normalizeToMusicWatch(id)
  if (isYoutubeUrl(text)) throw codedError('NO_RESULTS', 'No encontre una cancion en el link; pasa un link a 1 cancion, no un album')

  return buildSearchUrl(text)
}

function pickCoverUrl(info, id) {
  if (info.thumbnail && /^https?:\/\//i.test(info.thumbnail)) return info.thumbnail

  const thumbnails = Array.isArray(info.thumbnails) ? info.thumbnails : []
  const withUrl = thumbnails.filter((thumb) => thumb?.url && /^https?:\/\//i.test(thumb.url))

  if (withUrl.length > 0) {
    const sorted = [...withUrl].sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))
    return sorted[0].url
  }

  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value) => String(value).padStart(2, '0')

  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`
  return `${minutes}:${pad(secs)}`
}

export async function fetchCover(coverUrl) {
  if (!coverUrl) return null

  const candidates = [...new Set([coverUrl, coverUrl.replace(/\/(maxresdefault|sddefault)\.jpg/i, '/hqdefault.jpg')])]

  for (const url of candidates) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) continue

      const buffer = Buffer.from(await response.arrayBuffer())
      if (buffer.length > 0) return buffer
    } catch {
    }
  }

  return null
}

function tempDir() {
  fs.mkdirSync(config.paths.temp, { recursive: true })
  return fs.mkdtempSync(path.join(config.paths.temp, 'yt-'))
}

function clearDir(dir) {
  for (const name of fs.readdirSync(dir)) {
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true })
    } catch {
    }
  }
}

function withoutCookieArgs(args) {
  const out = []

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (COOKIE_ARGS.has(arg)) {
      index += 1
      continue
    }
    if (/^--cookies(=|-from-browser=)/.test(arg)) continue
    out.push(arg)
  }

  return out
}

function buildArgs(dir, target, { downloadAudio, withCookies, fragments = true }) {
  const args = [
    '--no-warnings',
    '--no-progress',
    '--force-ipv4',
    '--playlist-end',
    '1',
  ]

  if (downloadAudio) {
    args.push(
      '-x',
      '--audio-format',
      'mp3',
      '--audio-quality',
      AUDIO_BITRATE,
      '-f',
      'bestaudio/best',
    )

    // Descargar fragmentos en paralelo acelera, pero algunos videos/redes
    // devuelven 403 con -N. El fallback reintenta sin fragmentos.
    if (fragments) args.push('-N', CONCURRENT_FRAGMENTS)
  } else {
    // Primer paso: solo leemos metadata y portada, sin bajar el audio.
    args.push('--no-check-formats', '--skip-download', '--write-info-json', '--write-thumbnail')
  }

  const extraArgs = Array.isArray(config.ytDlpArgs) ? config.ytDlpArgs : []
  args.push(...(withCookies ? extraArgs : withoutCookieArgs(extraArgs)))

  args.push('-o', path.join(dir, '%(id)s.%(ext)s'), target)

  return args
}

async function execYtDlp(dir, target, options) {
  return execFileAsync(config.ytDlpPath, buildArgs(dir, target, options), {
    timeout: DOWNLOAD_TIMEOUT,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  })
}

async function runYtDlp(dir, target, options) {
  try {
    return await execYtDlp(dir, target, { ...options, withCookies: true })
  } catch (error) {
    const extraArgs = Array.isArray(config.ytDlpArgs) ? config.ytDlpArgs : []
    const usesCookies = extraArgs.some((arg) => COOKIE_ARGS.has(arg) || /^--cookies(=|-from-browser=)/.test(arg))
    const canRetry = usesCookies && COOKIE_FALLBACK.test(error.message)

    if (!canRetry) throw error

    // El intento con cookies pudo dejar archivos a medias; se limpian antes
    // de reintentar sin cookies para no leer un MP3 incompleto.
    clearDir(dir)

    try {
      return await execYtDlp(dir, target, { ...options, withCookies: false })
    } catch (retryError) {
      throw retryError
    }
  }
}

function readInfo(dir) {
  for (const name of fs.readdirSync(dir).filter((name) => name.endsWith('.info.json'))) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
      if (parsed && parsed._type !== 'playlist' && (parsed.id || parsed.title)) return parsed
    } catch {
    }
  }

  return null
}

function buildSong(info, id) {
  return {
    id,
    title: info.track || info.title || 'cancion',
    artist: info.artist || info.channel || info.uploader || '',
    album: info.album || '',
    duration: Number(info.duration) || 0,
  }
}

async function readCover(dir, info, id) {
  const thumbName = fs.readdirSync(dir).find(
    (name) =>
      !name.endsWith('.mp3') &&
      !name.endsWith('.json') &&
      !name.endsWith('.part') &&
      THUMBNAIL_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)),
  )

  if (thumbName) return fs.readFileSync(path.join(dir, thumbName))

  return fetchCover(pickCoverUrl(info, id))
}

// Paso 1: busca la cancion y trae solo portada + datos (sin descargar audio).
export async function fetchYtMusicSong(query) {
  const dir = tempDir()

  try {
    const target = resolveTarget(query)

    try {
      await runYtDlp(dir, target, { downloadAudio: false })
    } catch (error) {
      throw codedError('DOWNLOAD_FAILED', `yt-dlp fallo: ${error.message}`)
    }

    const info = readInfo(dir)
    if (!info) throw codedError('NO_RESULTS', 'No encontre musica en YouTube Music')

    const id = info.id || ''
    const song = buildSong(info, id)
    const cover = await readCover(dir, info, id)
    const url = id ? normalizeToMusicWatch(id) : target

    return { song, cover, url }
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
    }
  }
}

// YouTube Music a veces entrega listas de formatos distintas a youtube.com para
// el mismo video. Si la descarga falla con el link de Music, reintentamos con el
// link normal y, como ultimo recurso, sin fragmentos en paralelo.
export function buildAudioAttempts(url) {
  const id = extractYoutubeVideoId(url)
  const attempts = []

  if (id) {
    attempts.push({ target: normalizeToMusicWatch(id), fragments: true })
    attempts.push({ target: `https://www.youtube.com/watch?v=${id}`, fragments: true })
    attempts.push({ target: `https://www.youtube.com/watch?v=${id}`, fragments: false })
  } else if (url) {
    attempts.push({ target: url, fragments: true })
    attempts.push({ target: url, fragments: false })
  }

  return attempts
}

function describeYtDlpError(error) {
  const raw = String(error?.stderr || error?.message || error || '').trim()
  const line = raw
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .pop()

  return line || 'error desconocido'
}

function readDownloadedAudio(dir) {
  const audioName = fs.readdirSync(dir).find((name) => AUDIO_EXTENSIONS.some((ext) => name.endsWith(ext)))
  if (!audioName) throw codedError('NO_RESULTS', 'No encontre musica en YouTube Music')

  const audioPath = path.join(dir, audioName)
  const stat = fs.statSync(audioPath)

  if (stat.size === 0) throw new Error('El audio descargado esta vacio')
  if (stat.size > MAX_AUDIO_BYTES) throw codedError('TOO_LARGE', 'La cancion es demasiado grande')

  return fs.readFileSync(audioPath)
}

// Paso 2: descarga el MP3 ya elegido, usando el link exacto del video.
export async function downloadYtMusicAudio(url) {
  const attempts = buildAudioAttempts(url)
  if (attempts.length === 0) throw codedError('NO_RESULTS', 'No hay una cancion valida para descargar')

  const failures = []

  for (const [index, attempt] of attempts.entries()) {
    const dir = tempDir()

    try {
      await runYtDlp(dir, attempt.target, { downloadAudio: true, fragments: attempt.fragments })
      return { audio: readDownloadedAudio(dir) }
    } catch (error) {
      // Si el audio ya se bajo pero pesa demasiado, ningun otro intento lo hara
      // mas pequeño: se corta de inmediato.
      if (error.code === 'TOO_LARGE') throw error

      const reason = describeYtDlpError(error)
      failures.push(reason)
      console.log(
        `[WARN] .yt intento ${index + 1}/${attempts.length} fallo (${attempt.target}): ${reason}`,
      )
    } finally {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
      }
    }
  }

  const error = codedError('DOWNLOAD_FAILED', `yt-dlp fallo: ${failures[failures.length - 1]}`)
  error.attempts = failures
  throw error
}

// Compatibilidad: busca y descarga en un solo paso (el comando .yt usa las dos funciones por separado).
export async function downloadYtMusicSong(query) {
  const { song, cover, url } = await fetchYtMusicSong(query)
  const { audio } = await downloadYtMusicAudio(url)

  return { song, audio, cover }
}

export { MAX_AUDIO_BYTES }
