import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { createHttpTiming, httpDetails, withHttpTiming } from './http-timing.js'
import { perfStage, perfTool } from './perf.js'
import { removeTempDir } from './temp.js'
import { assertAllowedDownloadUrl, assertAllowedMediaUrl } from './url.js'

const execFileAsync = promisify(execFile)

const MAX_VIDEO_BYTES = 64 * 1024 * 1024
// Un espejo que no manda headers en 9 s se descarta y se pasa al siguiente.
const MEDIA_TTFB_TIMEOUT_MS = 9000
// Una vez que hay bytes, el limite es amplio para no cortar videos grandes.
const MEDIA_TRANSFER_TIMEOUT_MS = 300000
// Con varios espejos disponibles no se insiste en el mismo: un intento por URL.
const MEDIA_ATTEMPTS_WITH_MIRRORS = 1
// Sin espejos (foto o musica suelta) se permite un reintento por fallo de red.
const MEDIA_ATTEMPTS_SINGLE = 2
const URL_PATTERN = /https?:\/\/(?:[a-z0-9-]+\.)*tiktok\.com\/[^\s]+/i
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const API_HEADERS = {
  'user-agent': USER_AGENT,
  accept: 'application/json,text/plain,*/*',
}
const MEDIA_HEADERS = {
  'user-agent': USER_AGENT,
  referer: 'https://www.tiktok.com/',
  accept: '*/*',
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// tikwm limita a 1 solicitud por segundo por IP. Todo el trafico del proceso
// pasa por esta fila para no chocar con el limite y quemar reintentos contra
// el: varias descargas a la vez (usuarios distintos o reintentos) se espacian
// en vez de disparar en paralelo.
export function createSpacedQueue(minIntervalMs) {
  let chain = Promise.resolve()
  let lastStart = 0

  return function enqueue(task) {
    const run = chain.then(async () => {
      const wait = lastStart + minIntervalMs - Date.now()
      if (wait > 0) await delay(wait)
      lastStart = Date.now()
      return task()
    })
    chain = run.then(
      () => {},
      () => {},
    )
    return run
  }
}

const TIKWM_MIN_INTERVAL_MS = 1100
const enqueueTikwmRequest = createSpacedQueue(TIKWM_MIN_INTERVAL_MS)

function tooLargeError() {
  const error = new Error('El video es demasiado grande')
  error.code = 'TOO_LARGE'
  return error
}

export function extractTikTokUrl(text) {
  const match = String(text ?? '').match(URL_PATTERN)
  if (!match) return null

  const url = match[0]
  try {
    const parsed = new URL(url)
    const video = parsed.pathname.match(/\/(video|photo)\/(\d+)/)
    if (video) return `https://www.tiktok.com/@_/${video[1]}/${video[2]}`
    return url
  } catch {
    return url
  }
}

function isTikTokUrl(url) {
  try {
    const parsed = new URL(url)
    return /(^|\.)tiktok\.com$/i.test(parsed.hostname)
  } catch {
    return false
  }
}

// Enlaces cortos (vt./vm.): yt-dlp suele cortar la conexion con ellos, asi que
// se intenta tikwm primero y yt-dlp queda como respaldo.
export function isShortTikTokUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'vt.tiktok.com' || host === 'vm.tiktok.com'
  } catch {
    return false
  }
}

// Post en modo foto ("slideshow"): TikTok lo sirve en /photo/<id>, no en
// /video/<id>. yt-dlp lo rechaza ("Unsupported URL") y tikwm no devuelve un
// video: devuelve las imagenes (`images`) y la pista de musica como `play`
// (audio_mpeg). Hay que montar el video nosotros con ffmpeg.
function isPhotoUrl(url) {
  try {
    return /\/photo\/\d+/.test(new URL(url).pathname)
  } catch {
    return false
  }
}

// Dos relojes distintos: uno corto para los headers/TTFB (un espejo muerto se
// descarta rapido) y otro amplio para el cuerpo una vez que empezo a transferir.
// `attempts` lo decide el llamador: con varios espejos en la lista basta uno.
export async function fetchWithRetry(
  url,
  {
    headers,
    timeout = 30000,
    ttfbTimeout = timeout,
    attempts = 3,
    retryDelayMs = 500,
    stats,
    fetchImpl = fetch,
  } = {},
) {
  let lastError

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (stats) stats.attempts = attempt

    const timing = createHttpTiming(url)
    if (stats) stats.timing = timing

    const controller = new AbortController()
    const overallTimeout = AbortSignal.timeout(timeout)
    let ttfbTimer = null
    const ttfb = new Promise((resolve, reject) => {
      if (!(ttfbTimeout > 0)) return
      ttfbTimer = setTimeout(() => {
        const error = new Error(`Sin respuesta en ${ttfbTimeout} ms (TTFB)`)
        error.code = 'ETIMEDOUT'
        controller.abort(error)
        reject(error)
      }, ttfbTimeout)
    })

    try {
      const signal = AbortSignal.any([controller.signal, overallTimeout])
      const response = await withHttpTiming(timing, () =>
        Promise.race([fetchImpl(url, { headers, signal }), ttfb]),
      )
      clearTimeout(ttfbTimer)

      // 403/404/429 no mejoran reintentando: el llamador pasa al siguiente
      // espejo. Solo los 5xx tienen una segunda oportunidad.
      if (response.status >= 500 && attempt < attempts) {
        lastError = new Error(`El servidor respondio ${response.status}`)
        response.body?.cancel().catch(() => {})
        await delay(retryDelayMs * attempt)
        continue
      }

      return response
    } catch (error) {
      clearTimeout(ttfbTimer)
      lastError =
        controller.signal.aborted && controller.signal.reason instanceof Error
          ? controller.signal.reason
          : error
      if (attempt < attempts) await delay(retryDelayMs * attempt)
    }
  }

  throw lastError
}

async function probeFile(filePath) {
  const { stdout } = await execFileAsync(
    config.ffprobePath,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,width,height',
      '-of',
      'json',
      filePath,
    ],
    { timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
  )

  const info = JSON.parse(stdout)
  const streams = Array.isArray(info.streams) ? info.streams : []
  const video = streams.find((stream) => stream.codec_type === 'video')

  return {
    duration: Number(info.format?.duration || 0),
    width: Number(video?.width || 0),
    height: Number(video?.height || 0),
    hasVideo: Boolean(video),
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  }
}

async function probeBuffer(buffer, dir) {
  const filePath = path.join(dir, `probe-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`)
  fs.writeFileSync(filePath, buffer)
  try {
    return await probeFile(filePath)
  } finally {
    fs.rmSync(filePath, { force: true })
  }
}

// Un buffer "de video" que en realidad es solo el mp3 de la musica no sirve:
// ni se puede mandar como video ni se puede hacer sticker con el.
async function bufferHasVideo(buffer, dir) {
  try {
    return (await probeBuffer(buffer, dir)).hasVideo
  } catch {
    return false
  }
}

async function downloadWithYtDlp(url, dir) {
  assertAllowedDownloadUrl(url)
  const template = path.join(dir, 'video.%(ext)s')

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '-f',
    // `download` / `download_addr` en TikTok es la copia re-renderizada CON
    // marca de agua; `play` / `play_addr*` son las versiones limpias.
    // `b[format_id!^=download][format_id!*=wm]` excluye copias `download*`
    // / IDs que contienen `wm` / `wmplay` (watermarked); nunca elegir `wmplay`.
    'play/play_addr/play_addr_h264/play_addr_bytevc1/b[format_id!^=download][format_id!*=wm]',
    '-o',
    template,
    '--',
    url,
  ]

  await perfTool('yt-dlp', args, { site: 'TikTok', outputDir: dir }, () =>
    execFileAsync(
      config.ytDlpPath,
      args,
      {
        timeout: 300000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      },
    ),
  )

  const fileName = fs.readdirSync(dir).find((name) => name.startsWith('video.'))
  if (!fileName) throw new Error('yt-dlp no dejo ningun archivo')

  const filePath = path.join(dir, fileName)
  const stat = fs.statSync(filePath)

  if (stat.size === 0) throw new Error('El video descargado esta vacio')
  if (stat.size > MAX_VIDEO_BYTES) throw tooLargeError()

  return fs.readFileSync(filePath)
}

function absolutize(playUrl) {
  const first = Array.isArray(playUrl) ? playUrl[0] : playUrl
  if (!first) return null
  if (/^https?:\/\//i.test(first)) return first
  if (first.startsWith('//')) return `https:${first}`
  return `https://www.tikwm.com${first.startsWith('/') ? '' : '/'}${first}`
}

// Los espejos se prueban de mas a menos estable: primero los CDN directos de
// TikTok y al final el proxy de tikwm. Se deduplican URLs exactas y se conserva
// el orden original dentro de cada host (p. ej. hdplay antes que play). Dos URLs
// distintas del mismo host se mantienen: pueden ser archivos distintos y una
// puede funcionar cuando la otra no.
export function orderMediaCandidates(urls) {
  const unique = [...new Set(urls.filter(Boolean))]
  const rank = (url) => {
    try {
      const host = new URL(url).hostname.toLowerCase()
      if (/(^|\.)(tiktokcdn[^.]*|tiktokv)\.com$/.test(host) || /(^|\.)tiktok\.com$/.test(host)) {
        return 0
      }
      if (/(^|\.)tikwm\.com$/.test(host)) return 1
      return 2
    } catch {
      return 3
    }
  }

  return unique
    .map((url, index) => ({ url, index, rank: rank(url) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ url }) => url)
}

async function downloadMediaUrl(mediaUrl, { attempts = MEDIA_ATTEMPTS_SINGLE } = {}) {
  assertAllowedMediaUrl(mediaUrl)

  const host = new URL(mediaUrl).hostname
  const stats = { attempts: 0 }
  let buffer = null

  await perfStage(
    'tikwm.media',
    async () => {
      const media = await fetchWithRetry(mediaUrl, {
        headers: MEDIA_HEADERS,
        timeout: MEDIA_TRANSFER_TIMEOUT_MS,
        ttfbTimeout: MEDIA_TTFB_TIMEOUT_MS,
        attempts,
        stats,
      })

      if (!media.ok) {
        media.body?.cancel().catch(() => {})
        throw new Error(`El servidor respondio ${media.status}`)
      }

      const declaredSize = Number(media.headers.get('content-length') || 0)
      if (declaredSize > MAX_VIDEO_BYTES) throw tooLargeError()

      buffer = Buffer.from(await media.arrayBuffer())
      if (buffer.length === 0) throw new Error('El video descargado esta vacio')
      if (buffer.length > MAX_VIDEO_BYTES) throw tooLargeError()

      return buffer
    },
    (ms) => ({
      host,
      attempts: stats.attempts,
      bytes: buffer?.length || 0,
      speed:
        buffer?.length && ms > 0
          ? `${Math.round(buffer.length / 1024 / (ms / 1000))}KB/s`
          : undefined,
      ...httpDetails(stats.timing),
    }),
  )

  return buffer
}

const SLIDESHOW_FPS = 10
const SLIDESHOW_MAX_SIDE = 1080
const SLIDESHOW_MAX_DURATION = 300
const SLIDESHOW_DEFAULT_PER_IMAGE_SECONDS = 3

function evenDimension(value) {
  return Math.max(2, Math.round(value / 2) * 2)
}

// Monta el "video" de un post de fotos: cada foto se muestra pareja con la
// duracion de la musica. Asi .tiktok puede mandar el video y .ss/.tiktok
// sticker pueden hacer el sticker igual que con un video normal.
async function buildSlideshowVideo({ images, musicCandidates, musicDuration, dir }) {
  const slideDir = fs.mkdtempSync(path.join(dir, 'slideshow-'))

  const downloaded = await Promise.all(
    images.map(async (image, index) => {
      try {
        const mediaUrl = absolutize(image)
        if (!mediaUrl) return null
        const buffer = await downloadMediaUrl(mediaUrl)
        const filePath = path.join(slideDir, `img-${index}.bin`)
        fs.writeFileSync(filePath, buffer)
        return filePath
      } catch (error) {
        if (error.code === 'TOO_LARGE') throw error
        console.log(`[TIKTOK] No pude descargar una foto del post: ${error.message}`)
        return null
      }
    }),
  )
  const imagePaths = downloaded.filter(Boolean)
  if (imagePaths.length === 0) {
    throw new Error('tikwm no devolvio ninguna foto descargable')
  }

  let musicPath = null
  for (const musicUrl of [...new Set(musicCandidates.filter(Boolean))]) {
    try {
      fs.writeFileSync(path.join(slideDir, 'music.bin'), await downloadMediaUrl(musicUrl))
      musicPath = path.join(slideDir, 'music.bin')
      break
    } catch (error) {
      if (error.code === 'TOO_LARGE') throw error
      console.log(`[TIKTOK] No pude descargar la musica del post: ${error.message}`)
    }
  }

  let totalDuration = 0
  if (musicPath) {
    try {
      totalDuration = (await probeFile(musicPath)).duration
    } catch {
      totalDuration = 0
    }
  }
  if (!(totalDuration > 0)) totalDuration = Number(musicDuration || 0)
  if (!(totalDuration > 0)) {
    totalDuration = imagePaths.length * SLIDESHOW_DEFAULT_PER_IMAGE_SECONDS
  }
  totalDuration = Math.min(totalDuration, SLIDESHOW_MAX_DURATION)
  const perImage = totalDuration / imagePaths.length

  let width = SLIDESHOW_MAX_SIDE
  let height = SLIDESHOW_MAX_SIDE
  try {
    const info = await probeFile(imagePaths[0])
    if (info.width > 0 && info.height > 0) {
      const scale = Math.min(1, SLIDESHOW_MAX_SIDE / Math.max(info.width, info.height))
      width = evenDimension(info.width * scale)
      height = evenDimension(info.height * scale)
    }
  } catch {
    // Sin medidas: se usa el lienzo cuadrado por defecto.
  }

  const filters = imagePaths.map((_, index) => {
    const label = imagePaths.length === 1 ? 'outv' : `v${index}`
    return (
      `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${SLIDESHOW_FPS},` +
      `format=yuv420p[${label}]`
    )
  })
  if (imagePaths.length > 1) {
    const labels = imagePaths.map((_, index) => `[v${index}]`).join('')
    filters.push(`${labels}concat=n=${imagePaths.length}:v=1:a=0[outv]`)
  }

  const args = ['-v', 'error', '-y']
  for (const imagePath of imagePaths) {
    args.push('-loop', '1', '-framerate', String(SLIDESHOW_FPS), '-t', perImage.toFixed(3), '-i', imagePath)
  }
  if (musicPath) args.push('-i', musicPath)
  args.push('-filter_complex', filters.join(';'), '-map', '[outv]')
  if (musicPath) args.push('-map', `${imagePaths.length}:a:0`)
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p')
  if (musicPath) args.push('-c:a', 'aac', '-b:a', '128k')

  const outputPath = path.join(slideDir, 'slideshow.mp4')
  args.push('-t', totalDuration.toFixed(3), outputPath)

  await perfTool('ffmpeg', args, { purpose: 'slideshow', outputPath }, () =>
    execFileAsync(config.ffmpegPath, args, {
      timeout: 300000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    }),
  )

  const stat = fs.statSync(outputPath)
  if (stat.size === 0) throw new Error('El slideshow generado esta vacio')
  if (stat.size > MAX_VIDEO_BYTES) throw tooLargeError()

  console.log(
    `[TIKTOK] post de fotos: ${imagePaths.length} imagen(es), musica de ${totalDuration.toFixed(1)}s -> slideshow de ${width}x${height}`,
  )

  return fs.readFileSync(outputPath)
}

async function fetchTikwmData(url) {
  const endpoint = new URL(config.tiktok.fallbackApi)
  endpoint.searchParams.set('url', url)
  endpoint.searchParams.set('hd', '1')

  const stats = { attempts: 0 }
  let status = 0
  const response = await perfStage(
    'tikwm.api',
    async () => {
      const result = await fetchWithRetry(endpoint, {
        headers: API_HEADERS,
        timeout: 30000,
        stats,
        fetchImpl: (requestUrl, options) =>
          enqueueTikwmRequest(() => fetch(requestUrl, options)),
      })
      status = result.status
      return result
    },
    () => ({
      host: endpoint.hostname,
      attempts: stats.attempts,
      status,
      ...httpDetails(stats.timing),
    }),
  )

  if (!response.ok) throw new Error(`tikwm respondio ${response.status}`)

  return response.json()
}

// Los enlaces cortos (vt/vm.tiktok.com) a veces le dan "Url parsing is
// failed!" a tikwm; con la URL larga canonica (/photo/<id> o /video/<id>)
// acepta el enlace sin problema.
async function resolveShortTikTokUrl(url) {
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    })
    response.body?.cancel().catch(() => {})
    const match = String(response.url || '').match(/\/(video|photo)\/(\d+)/)
    if (match) return `https://www.tiktok.com/@_/${match[1]}/${match[2]}`
  } catch {
    // Sin resolucion: se reintenta con la URL original.
  }
  return null
}

async function downloadWithTikwm(url, dir) {
  let json = await fetchTikwmData(url)

  if (json.code !== 0 || !json.data) {
    const firstMessage = json.msg || 'tikwm no devolvio el video'
    await delay(1500)
    json = await fetchTikwmData(url)

    if (json.code !== 0 || !json.data) {
      const canonical = await resolveShortTikTokUrl(url)
      if (canonical && canonical !== url) {
        await delay(1000)
        json = await fetchTikwmData(canonical)
      }
    }

    if (json.code !== 0 || !json.data) {
      throw new Error(json.msg || firstMessage)
    }
  }

  const data = json.data
  const images = Array.isArray(data.images) ? data.images.filter(Boolean) : []
  const musicCandidates = [
    absolutize(data.music),
    absolutize(data.music_info?.play),
    absolutize(data.play),
    absolutize(data.hdplay),
  ]
  const playIsAudio = /mime_type=audio/i.test(`${data.play || ''} ${data.hdplay || ''}`)

  // En un post de fotos tikwm devuelve las imagenes y la musica en `play`;
  // no hay archivo de video que descargar.
  if (images.length > 0 && (playIsAudio || !Number(data.duration))) {
    return await buildSlideshowVideo({
      images,
      musicCandidates,
      musicDuration: data.music_info?.duration,
      dir,
    })
  }

  // Solo versiones SIN marca de agua: nunca `wmplay`, que es la copia con el logo
  // de TikTok quemado en el video.
  const candidates = [
    data.id ? `https://www.tikwm.com/video/media/play/${data.id}.mp4` : null,
    absolutize(data.hdplay),
    absolutize(data.play),
  ].filter(Boolean)

  if (candidates.length === 0) {
    if (images.length > 0) {
      return await buildSlideshowVideo({
        images,
        musicCandidates,
        musicDuration: data.music_info?.duration,
        dir,
      })
    }
    throw new Error('tikwm no devolvio una URL de video')
  }

  // Con varios espejos se hace un solo intento por URL: si un host no responde
  // en el TTFB o falla la conexion, se salta al siguiente en vez de esperar
  // ~50 s repitiendo el mismo espejo muerto. El ultimo si recibe un reintento:
  // ya no queda otro al que saltar.
  const mirrors = orderMediaCandidates(candidates)
  let lastError
  for (const [index, mediaUrl] of mirrors.entries()) {
    const attempts =
      index + 1 < mirrors.length
        ? MEDIA_ATTEMPTS_WITH_MIRRORS
        : MEDIA_ATTEMPTS_SINGLE
    try {
      const buffer = await downloadMediaUrl(mediaUrl, { attempts })
      if (await bufferHasVideo(buffer, dir)) return buffer
      lastError = new Error('tikwm devolvio solo audio, no un video')
      console.log(`[TIKTOK] Lo de ${new URL(mediaUrl).host} no es un video (sin stream de video), lo descarto`)
    } catch (error) {
      if (error.code === 'TOO_LARGE') throw error
      lastError = error
      console.log(`[TIKTOK] No pude descargar desde ${new URL(mediaUrl).host}: ${error.message}`)
    }
  }

  if (images.length > 0) {
    console.log('[TIKTOK] tikwm no dio un video usable; monto el slideshow con las fotos del post...')
    return await buildSlideshowVideo({
      images,
      musicCandidates,
      musicDuration: data.music_info?.duration,
      dir,
    })
  }

  throw lastError
}

async function downloadTikTokOnce(url, dir) {
  if (isPhotoUrl(url)) {
    console.log('[TIKTOK] Es un post de fotos (/photo/): yt-dlp no lo soporta, voy directo a tikwm...')
    return await downloadWithTikwm(url, dir)
  }

  const shortLink = isShortTikTokUrl(url)

  if (shortLink) {
    try {
      return await downloadWithTikwm(url, dir)
    } catch (error) {
      if (error.code === 'TOO_LARGE') throw error
      console.log(`[TIKTOK] tikwm fallo (${error.message}). Probando yt-dlp...`)
    }
  }

  let ytBuffer
  try {
    ytBuffer = await downloadWithYtDlp(url, dir)
  } catch (error) {
    if (error.code === 'TOO_LARGE') throw error
    // Con enlace corto tikwm ya fallo antes: no se repite.
    if (shortLink) throw error
    console.log(`[TIKTOK] yt-dlp fallo (${error.message}). Probando tikwm...`)
    return await downloadWithTikwm(url, dir)
  }

  if (await bufferHasVideo(ytBuffer, dir)) return ytBuffer

  if (shortLink) throw new Error('yt-dlp devolvio solo audio (sin video)')

  console.log('[TIKTOK] yt-dlp devolvio solo audio (sin video). Probando tikwm...')
  return await downloadWithTikwm(url, dir)
}

const ATTEMPTS = 2
const RETRY_DELAY_MS = 2000
// Un fallo rapido suele ser transitorio (DNS, red, limite del espejo) y un
// reintento lo resuelve, que es lo mismo que hacia el usuario a mano. Si el
// intento ya duro minutos, reintentar solo duplica la espera.
const RETRY_MAX_ATTEMPT_MS = 90000

export async function downloadTikTokVideo(url) {
  assertAllowedDownloadUrl(url)
  if (!isTikTokUrl(url)) {
    const error = new Error('El enlace no es de TikTok')
    error.code = 'BAD_URL'
    throw error
  }

  let lastError
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    fs.mkdirSync(config.paths.temp, { recursive: true })
    const dir = fs.mkdtempSync(path.join(config.paths.temp, 'tiktok-'))
    const startedAt = Date.now()

    try {
      return await downloadTikTokOnce(url, dir)
    } catch (error) {
      lastError = error
      const fatal = error.code === 'TOO_LARGE' || error.code === 'BAD_URL'
      if (fatal || attempt >= ATTEMPTS || Date.now() - startedAt > RETRY_MAX_ATTEMPT_MS) {
        throw error
      }
    } finally {
      removeTempDir(dir)
    }

    console.log(
      `[TIKTOK] Fallo el intento ${attempt} (${lastError.message}). Reintento en ${RETRY_DELAY_MS} ms...`,
    )
    await delay(RETRY_DELAY_MS)
  }

  throw lastError
}

export { MAX_VIDEO_BYTES }
