import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { perfStage, perfTool } from './perf.js'

const execFileAsync = promisify(execFile)

const MAX_AUDIO_BYTES = 16 * 1024 * 1024
const DOWNLOAD_TIMEOUT = 300000
const CONCURRENT_FRAGMENTS = '2'
// Bitrate maximo esperado del selector: sirve para rechazar mezclas largas
// antes de bajar nada (--max-filesize no aborta temprano en formatos HLS).
const ESTIMATED_MAX_ABR = 70000
// Menor bitrate disponible que siga sonando bien: opus ~50-70 kbps.
// Si YouTube no lo ofrece, cae al m4a original o a lo mejor disponible.
const AUDIO_SELECTOR = 'bestaudio[abr<=70]/bestaudio[ext=m4a]/bestaudio'
const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.ogg', '.opus', '.webm', '.aac']
const THUMBNAIL_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/
const COOKIE_ARGS = new Set(['--cookies', '--cookies-from-browser'])
// YouTube degrada las sesiones con cookies (devuelve solo storyboards) y yt-dlp
// responde "Requested format is not available". En ese caso reintentamos sin cookies.
const COOKIE_FALLBACK = /Requested format is not available|The page needs to be reloaded|Sign in to confirm/i
const MAX_FILESIZE_ERROR = /max-filesize|larger than|exceeds the maximum/i

const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const CACHE_MAX_BYTES = 256 * 1024 * 1024

// Cache en disco de audios ya descargados y listos para enviar. El prefetch
// escribe con TTL corto (5 min) y la confirmacion lo alarga a 24 h.
const musicCache = {
  dir: config.paths.musicCache,
  ttlMs: CACHE_TTL_MS,
  maxBytes: CACHE_MAX_BYTES,
}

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

// Comando de descarga de audio: sin video, sin playlist, con tope de tamaño
// ANTES de bajar bytes y timeouts para que un socket colgado no bloquee la cola.
export function buildAudioArgs(dir, target, { fragments = true, maxBytes = MAX_AUDIO_BYTES, extraArgs = [] } = {}) {
  const args = [
    '--no-warnings',
    '--no-progress',
    '--force-ipv4',
    '--no-playlist',
    '-f',
    AUDIO_SELECTOR,
    '--max-filesize',
    String(maxBytes),
    '--socket-timeout',
    '30',
    '--retries',
    '3',
    '--fragment-retries',
    '3',
  ]

  // Descargar fragmentos en paralelo acelera, pero algunos videos/redes
  // devuelven 403 con -N. El fallback reintenta sin fragmentos.
  if (fragments) args.push('-N', CONCURRENT_FRAGMENTS)

  args.push(...extraArgs)
  args.push('-o', path.join(dir, '%(id)s.%(ext)s'), target)

  return args
}

function buildArgs(dir, target, { downloadAudio, withCookies, fragments = true }) {
  const extraArgs = Array.isArray(config.ytDlpArgs) ? config.ytDlpArgs : []
  const cookies = withCookies ? extraArgs : withoutCookieArgs(extraArgs)

  if (downloadAudio) return buildAudioArgs(dir, target, { fragments, extraArgs: cookies })

  // Primer paso: solo leemos metadata y portada, sin bajar el audio.
  const args = [
    '--no-warnings',
    '--no-progress',
    '--force-ipv4',
    '--playlist-end',
    '1',
    '--no-check-formats',
    '--skip-download',
    '--write-info-json',
    '--write-thumbnail',
  ]

  // En una busqueda el target es una lista de resultados: --no-playlist la rompe.
  if (extractYoutubeVideoId(target)) args.push('--no-playlist')

  args.push(...cookies)
  args.push('-o', path.join(dir, '%(id)s.%(ext)s'), target)

  return args
}

async function execYtDlp(dir, target, options) {
  const args = buildArgs(dir, target, options)

  return perfTool('yt-dlp', args, { target, outputDir: dir }, () =>
    execFileAsync(config.ytDlpPath, args, {
      timeout: DOWNLOAD_TIMEOUT,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    }),
  )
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
    // de reintentar sin cookies para no leer un audio incompleto.
    clearDir(dir)

    return execYtDlp(dir, target, { ...options, withCookies: false })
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
      await perfStage('metadata y portada', () => runYtDlp(dir, target, { downloadAudio: false }), { target })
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

// ---------------------------------------------------------------------------
// Cache en disco
// ---------------------------------------------------------------------------

export function cacheKeyFor(url) {
  return extractYoutubeVideoId(url) || ''
}

export function configureMusicCache(options = {}) {
  if (options.dir !== undefined) musicCache.dir = options.dir
  if (options.ttlMs !== undefined) musicCache.ttlMs = Math.max(0, Number(options.ttlMs) || 0)
  if (options.maxBytes !== undefined) musicCache.maxBytes = Math.max(0, Number(options.maxBytes) || 0)
  return { ...musicCache }
}

function metaPath(id) {
  return path.join(musicCache.dir, `${id}.json`)
}

function audioPath(id, ext) {
  return path.join(musicCache.dir, `${id}.${ext}`)
}

function readCacheMeta(id) {
  try {
    return JSON.parse(fs.readFileSync(metaPath(id), 'utf8'))
  } catch {
    return null
  }
}

export function removeMusicCache(id) {
  if (!id) return false

  const meta = readCacheMeta(id)
  let removed = false

  try {
    fs.rmSync(metaPath(id), { force: true })
    removed = true
  } catch {
  }

  if (meta?.ext) {
    try {
      fs.rmSync(audioPath(id, meta.ext), { force: true })
    } catch {
    }
  }

  return removed
}

export function removeMusicCacheIfExpired(id, { now = Date.now() } = {}) {
  const meta = readCacheMeta(id)
  if (!meta || Number(meta.expiresAt) > now) return false

  removeMusicCache(id)
  return true
}

export function readMusicCache(id, { now = Date.now() } = {}) {
  if (!id) return null

  const meta = readCacheMeta(id)
  if (!meta?.ext) return null

  if (Number(meta.expiresAt) <= now) {
    removeMusicCache(id)
    return null
  }

  try {
    const audio = fs.readFileSync(audioPath(id, meta.ext))
    if (!audio.length) {
      removeMusicCache(id)
      return null
    }
    return { audio, ext: meta.ext }
  } catch {
    removeMusicCache(id)
    return null
  }
}

export function writeMusicCache(id, { audio, ext = 'mp3', ttlMs = musicCache.ttlMs, now = Date.now() } = {}) {
  if (!id || !audio?.length) return null

  fs.mkdirSync(musicCache.dir, { recursive: true })
  const cleanExt = String(ext || 'mp3').replace(/^\./, '')
  const expiresAt = now + Math.max(0, Number(ttlMs) || 0)

  fs.writeFileSync(audioPath(id, cleanExt), audio)
  fs.writeFileSync(metaPath(id), JSON.stringify({ ext: cleanExt, bytes: audio.length, expiresAt }))
  sweepMusicCache({ now })

  return { ext: cleanExt, expiresAt }
}

export function touchMusicCache(id, { ttlMs = musicCache.ttlMs, now = Date.now() } = {}) {
  const meta = readCacheMeta(id)
  if (!meta?.ext) return null

  const expiresAt = Math.max(Number(meta.expiresAt) || 0, now + Math.max(0, Number(ttlMs) || 0))
  fs.writeFileSync(metaPath(id), JSON.stringify({ ...meta, expiresAt }))
  return expiresAt
}

export function sweepMusicCache({ now = Date.now(), maxBytes = musicCache.maxBytes } = {}) {
  let names
  try {
    names = fs.readdirSync(musicCache.dir)
  } catch {
    return 0
  }

  let removed = 0
  const alive = []

  for (const name of names.filter((entry) => entry.endsWith('.json'))) {
    const id = name.slice(0, -'.json'.length)
    const meta = readCacheMeta(id)

    if (!meta?.ext || Number(meta.expiresAt) <= now) {
      removeMusicCache(id)
      removed += 1
      continue
    }

    let bytes = 0
    try {
      bytes = fs.statSync(audioPath(id, meta.ext)).size
    } catch {
    }

    alive.push({ id, bytes, expiresAt: Number(meta.expiresAt) || 0 })
  }

  let total = alive.reduce((sum, entry) => sum + entry.bytes, 0)
  alive.sort((a, b) => a.expiresAt - b.expiresAt)

  for (const entry of alive) {
    if (total <= maxBytes) break
    removeMusicCache(entry.id)
    total -= entry.bytes
    removed += 1
  }

  return removed
}

function scheduleCacheExpiry(id, ttlMs) {
  const timer = setTimeout(() => removeMusicCacheIfExpired(id), Math.max(0, ttlMs))
  timer.unref?.()
}

// ---------------------------------------------------------------------------
// Descarga y preparacion del audio
// ---------------------------------------------------------------------------

export function audioPlanFor(extension) {
  const ext = String(extension || '').toLowerCase()

  // Opus dentro de webm/ogg se remuxea a ogg con -c:a copy (sin reencodear).
  if (ext === '.webm' || ext === '.opus' || ext === '.ogg') return { action: 'remux', ext: '.ogg' }
  // m4a/mp3 ya los reproduce WhatsApp: se envian tal cual.
  return { action: 'keep', ext }
}

async function remuxToOgg(input, output) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vn', '-c:a', 'copy', output]

  return perfTool('ffmpeg', args, { outputPath: output }, () =>
    execFileAsync(config.ffmpegPath, args, {
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    }),
  )
}

function findDownloadedFile(dir) {
  const name = fs
    .readdirSync(dir)
    .find((entry) => AUDIO_EXTENSIONS.some((ext) => entry.toLowerCase().endsWith(ext)))

  return name ? path.join(dir, name) : null
}

async function prepareAudio(dir) {
  const input = findDownloadedFile(dir)
  if (!input) throw codedError('NO_RESULTS', 'No encontre musica en YouTube Music')

  const plan = audioPlanFor(path.extname(input))
  if (plan.action !== 'remux') return input

  const output = path.join(dir, `${path.basename(input, path.extname(input))}${plan.ext}`)

  try {
    return await perfStage('remux a opus', () => remuxToOgg(input, output).then(() => output))
  } catch (error) {
    console.log(`[WARN] .yt no pudo remuxear a opus (${error.message}); envio el original.`)
    return input
  }
}

function readPreparedAudio(filePath) {
  const stat = fs.statSync(filePath)

  if (stat.size === 0) throw new Error('El audio descargado esta vacio')
  if (stat.size > MAX_AUDIO_BYTES) throw codedError('TOO_LARGE', 'La cancion es demasiado grande')

  return fs.readFileSync(filePath)
}

// Con la duracion de la vista previa se evita bajar una mezcla que no va a
// entrar en el limite. Se usa el bitrate maximo esperado del selector.
export function exceedsMaxDuration(duration, maxBytes = MAX_AUDIO_BYTES) {
  const seconds = Number(duration) || 0
  if (seconds <= 0) return false

  return seconds * (ESTIMATED_MAX_ABR / 8) > maxBytes
}

const inFlight = new Map()

// Paso 2: descarga el audio elegido y lo deja listo para enviar.
// Reutiliza la cache si el mismo video ya se bajo hace poco.
export async function downloadYtMusicAudio(url, { ttlMs = musicCache.ttlMs, duration = 0 } = {}) {
  const id = cacheKeyFor(url)

  const cached = readMusicCache(id)
  if (cached) {
    console.log(`[YT] cache hit ${id} (${cached.ext}, ${Math.round(cached.audio.length / 1024)} KB)`)
    return { audio: cached.audio }
  }

  if (exceedsMaxDuration(duration)) throw codedError('TOO_LARGE', 'La cancion es demasiado grande')

  if (id && inFlight.has(id)) return inFlight.get(id)

  const task = (async () => {
    const attempts = buildAudioAttempts(url)
    if (attempts.length === 0) throw codedError('NO_RESULTS', 'No hay una cancion valida para descargar')

    const failures = []

    for (const [index, attempt] of attempts.entries()) {
      const dir = tempDir()

      try {
        await perfStage(
          'descarga de audio',
          () => runYtDlp(dir, attempt.target, { downloadAudio: true, fragments: attempt.fragments }),
          { intento: index + 1, target: attempt.target },
        )

        const prepared = await prepareAudio(dir)
        const audio = readPreparedAudio(prepared)
        const ext = path.extname(prepared).slice(1) || 'mp3'

        if (id) {
          writeMusicCache(id, { audio, ext, ttlMs })
          scheduleCacheExpiry(id, ttlMs)
        }

        return { audio }
      } catch (error) {
        // Si el audio ya se bajo pero pesa demasiado, ningun otro intento lo
        // hara mas pequeño: se corta de inmediato.
        if (error.code === 'TOO_LARGE') throw error

        // --max-filesize aborta antes de bajar la mezcla completa.
        if (MAX_FILESIZE_ERROR.test(String(error.message || ''))) {
          throw codedError('TOO_LARGE', 'La cancion es demasiado grande')
        }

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
  })()

  if (id) inFlight.set(id, task)

  try {
    return await task
  } finally {
    if (id) inFlight.delete(id)
  }
}

// Compatibilidad: busca y descarga en un solo paso (el comando .yt usa las dos funciones por separado).
export async function downloadYtMusicSong(query) {
  const { song, cover, url } = await fetchYtMusicSong(query)
  const { audio } = await downloadYtMusicAudio(url)

  return { song, audio, cover }
}

export { MAX_AUDIO_BYTES }
