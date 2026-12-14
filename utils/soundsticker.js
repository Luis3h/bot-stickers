import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Exif, Sticker, setFfmpegPath } from 'wa-sticker-formatter'
import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  proto,
} from '@whiskeysockets/baileys'
import config from '../config.js'
import { analyzeVideoLoop } from './loopdetect.js'
import { rememberSent, sendTracked } from './outgoing.js'
import { removeTempDir } from './temp.js'

const execFileAsync = promisify(execFile)

if (config.ffmpegPath) {
  setFfmpegPath(config.ffmpegPath)
}

// Se intenta el video completo, sin tope de duracion. Si no cabe con la calidad
// normal, se prueba la escalera extendida (como -c) antes de recortar a 30 s.
const FALLBACK_DURATION = 30
const MAX_STATIC_AUDIO_DURATION = 240
const MAX_STICKER_BYTES = 950 * 1024
// WhatsApp reproduce el audio del sound sticker hasta ~950 KB. Por encima
// (~983 KB) el sticker llega pero el audio no suena ("no se pudo reproducir
// el audio"), asi que se deja margen bajo el limite observado. Es el tope para
// stickers estaticos (foto + audio), donde el audio es casi todo el payload.
const MAX_AUDIO_BYTES = 950_000
// En un sound sticker animado el audio compite con el video: se lleva como
// maximo el 25% del limite (~220 KB). A 60 s eso son ~29 kbps (~210 KB) en vez
// de los ~531 KB (71 kbps) de antes, y el video recibe el resto.
const AUDIO_BUDGET_RATIO = 0.25
const AUDIO_BUDGET_CAP = 220 * 1024
const AUDIO_BUDGET_BYTES = Math.min(
  AUDIO_BUDGET_CAP,
  Math.floor(MAX_STICKER_BYTES * AUDIO_BUDGET_RATIO),
)
const AUDIO_BITRATES = [64, 48, 40, 32, 24, 20, 16, 12]
// Un video casi estatico se manda como foto + audio: el audio no compite con el
// video y usa todo el presupuesto del sticker estatico (~950 KB). Nunca se baja
// de 20 kbps para que no suene robotico; a ese piso caben ~5 minutos.
const STATIC_AUDIO_MIN_KBPS = 20
const MAX_STATIC_SOUND_SECONDS = Math.floor(
  ((MAX_AUDIO_BYTES * 8) / 1000 / STATIC_AUDIO_MIN_KBPS) * 0.92,
)
// El fotograma unico va en HD: pesa ~20-40 KB y se ve nitido, en vez de gastar
// el presupuesto en un video que no se mueve.
const STATIC_FRAME_SIZE = 512
const STATIC_FRAME_QUALITY = 80
// En altavoces de celular no se nota la diferencia y ahorra mucho peso:
// Opus a 24 kHz mono; AAC/MP3 a 22.05 kHz.
const AUDIO_SAMPLE_RATES = { libopus: 24000, aac: 22050, libmp3lame: 22050 }
// Con el presupuesto nuevo, a 12 kbps (piso de Opus) caben ~2 minutos. Mas que
// eso no se conserva sin comerse el video, asi que se recorta solo el audio.
const MAX_FULL_AUDIO_SECONDS = Math.floor((AUDIO_BUDGET_BYTES * 8) / 1000 / 12 * 0.92)
// Margen extra que se descuenta del presupuesto del video ademas del audio.
const VIDEO_BUDGET_MARGIN = 16 * 1024
// Fluidez primero. Los videos cortos tienen mas presupuesto de peso por segundo,
// asi que pueden salir a FPS mas altos; los largos se mantienen en 15 fps.
// Antes todo iba a 10 fps (y, si no cabia, a 4 fps): un video de ~14 s se veia a tirones.
const TARGET_STICKER_FPS = 15
const SHORT_VIDEO_FPS = 24
const SHORT_VIDEO_MAX_DURATION = 16 // videos de 14 s y menos salen a 24 fps
const MEDIUM_VIDEO_FPS = 20
const MEDIUM_VIDEO_MAX_DURATION = 24
const MIN_SOURCE_FPS = 10
// Ultimo recurso cuando ni al piso de resolucion cabe: bajar de aqui ya se ve a tirones,
// pero es preferible a no mandar nada en un video largo y muy pesado.
const MIN_FALLBACK_FPS = 8
// Para estimar el peso real de un video no hace falta codificarlo entero: se
// codifican un par de segundos a dos calidades y se calcula la relacion peso/calidad.
const CALIBRATION_SIZE = 384
const CALIBRATION_QUALITIES = [30, 15]
const SAMPLE_SECONDS = 4
const SAFETY_MARGIN = 0.92
const QUALITY_GOOD = 20
const QUALITY_FALLBACK = 12
const QUALITY_MIN = 8
const MAX_QUALITY = 55
// De mayor a menor: se prefiere la resolucion mas alta que aguante una calidad decente.
// 224 y 192 son el ultimo recurso para videos largos y pesados; el audio dura lo mismo.
const RESOLUTIONS = [512, 448, 384, 320, 288, 256, 224, 192]
// Modo "duracion completa": antes de recortar a 30 s, se permite bajar aun mas la
// calidad para que videos de 2+ minutos quepan enteros. Se ve borroso y a tirones,
// pero conserva todo el video.
const EXTENDED_RESOLUTIONS = [192, 160, 144, 128]
const EXTENDED_QUALITY_MIN = 4
const EXTENDED_FPS_STEPS = [8, 6, 5, 4]
const NORMAL_FLOOR = { size: 192, fps: MIN_FALLBACK_FPS, quality: QUALITY_MIN }
const EXTENDED_FLOOR = {
  size: EXTENDED_RESOLUTIONS[EXTENDED_RESOLUTIONS.length - 1],
  fps: EXTENDED_FPS_STEPS[EXTENDED_FPS_STEPS.length - 1],
  quality: EXTENDED_QUALITY_MIN,
}
// El nivel 6 de libwebp tarda ~30x mas y solo ahorra ~2% de peso; el 4 es el equilibrio
// para todo el flujo. El 6 se reserva para el pase de nitidez de clips cortos o con
// bucle (pocos fotogramas), donde si compensa el detalle extra por kilobyte.
const WEBP_COMPRESSION_LEVEL = 4
const FILL_COMPRESSION_LEVEL = 6
const SLOW_COMPRESSION_MAX_DURATION = 20
// Si al sticker le sobran mas de 80 KB, ese espacio se cambia por nitidez.
const FILL_MIN_FREE_BYTES = 80 * 1024
// Un solo reintento de nitidez: no se prueba una escalera de calidades.
const FILL_MAX_QUALITY = 28
// En videos largos se arranca con un ajuste realista en vez de gastar
// codificaciones completas probando 15/12 fps que nunca caben.
const LONG_VIDEO_MIN_DURATION = 25
const VERY_LONG_VIDEO_MIN_DURATION = 40
const LONG_VIDEO_PROFILE = { fps: 10, size: 224, quality: 18 }
const VERY_LONG_VIDEO_PROFILE = { fps: 8, size: 192, quality: 14 }

function fpsFromRate(rate) {
  const [num, den] = String(rate || '').split('/').map(Number)
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 0
  return num / den
}

// No inventamos fotogramas: si el video ya viene a 12 fps, codificarlo a 15 solo
// duplicaria frames y gastaria peso. El techo depende de la duracion; el piso, 10.
function maxStickerFps(duration = 0) {
  if (duration <= SHORT_VIDEO_MAX_DURATION) return SHORT_VIDEO_FPS
  if (duration <= MEDIUM_VIDEO_MAX_DURATION) return MEDIUM_VIDEO_FPS
  return TARGET_STICKER_FPS
}

function stickerFps(sourceFps = 0, duration = 0) {
  const cap = maxStickerFps(duration)
  if (!(sourceFps > 0)) return cap
  return Math.max(MIN_SOURCE_FPS, Math.min(cap, Math.round(sourceFps)))
}

function clampQuality(value, minQuality = QUALITY_MIN) {
  if (!Number.isFinite(value)) return minQuality
  return Math.max(minQuality, Math.min(MAX_QUALITY, Math.round(value)))
}

// Plan de salida para un video casi estatico: un solo fotograma en HD y el audio
// con todo el presupuesto del sticker estatico, recortando solo lo que no cabe.
export function almostStaticPlan(duration) {
  const seconds = Math.max(1, Number(duration) || 0)

  return {
    seconds: Math.min(seconds, MAX_STATIC_SOUND_SECONDS),
    audioBudget: MAX_AUDIO_BYTES,
    audioMinKbps: STATIC_AUDIO_MIN_KBPS,
    frame: { size: STATIC_FRAME_SIZE, quality: STATIC_FRAME_QUALITY },
  }
}

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

async function runFfmpeg(args, timeout = 120000) {
  return execFileAsync(config.ffmpegPath, args, {
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  })
}

async function runFfprobe(args, timeout = 30000) {
  return execFileAsync(config.ffprobePath, args, {
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  })
}

async function probe(filePath) {
  const { stdout } = await runFfprobe([
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type,avg_frame_rate',
    '-of',
    'json',
    filePath,
  ])

  const info = JSON.parse(stdout)
  const streams = Array.isArray(info.streams) ? info.streams : []
  const video = streams.find((stream) => stream.codec_type === 'video')

  return {
    duration: Number(info.format?.duration || 0),
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
    hasVideo: Boolean(video),
    fps: video ? fpsFromRate(video.avg_frame_rate) : 0,
  }
}

async function probeDuration(filePath) {
  const { stdout } = await runFfprobe([
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=nw=1:nk=1',
    filePath,
  ])

  return Number(stdout.trim())
}

async function buildWebp(input, duration, fps, quality, maxSize = 0) {
  return new Sticker(input, {
    pack: config.pack,
    author: config.author,
    type: config.sticker.type,
    maxSize,
    maxDuration: duration,
    fps,
    quality,
  }).toMessage()
}

// Un video casi estatico solo aporta una imagen: se extrae un unico fotograma
// cuadrado (HD) y se manda como sticker estatico.
async function extractFrame(inputPath, start, dir, size = STATIC_FRAME_SIZE) {
  const outputPath = path.join(dir, 'frame.png')

  await runFfmpeg([
    '-v', 'error', '-y',
    ...(start > 0 ? ['-ss', String(start)] : []),
    '-i', inputPath,
    '-frames:v', '1',
    '-an', '-sn', '-dn',
    '-vf', `scale=${size}:${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}:${size}`,
    outputPath,
  ])

  return fs.readFileSync(outputPath)
}

async function encodeAudio(
  inputPath,
  duration,
  dir,
  bitrates = AUDIO_BITRATES,
  start = 0,
  maxBytes = MAX_AUDIO_BYTES,
) {
  let lastSize = 0
  const seek = start > 0 ? ['-ss', String(start)] : []
  const codec = 'libopus'
  const sampleRate = AUDIO_SAMPLE_RATES[codec] || 24000

  for (const bitrate of bitrates) {
    const outputPath = path.join(dir, `audio-${bitrate}.ogg`)

    await runFfmpeg([
      '-v',
      'error',
      '-y',
      ...seek,
      '-i',
      inputPath,
      '-map',
      '0:a:0',
      '-vn',
      '-sn',
      '-dn',
      '-c:a',
      codec,
      '-b:a',
      `${bitrate}k`,
      // VBR constrained respeta el bitrate pedido: con VBR normal un clip de
      // 60 s a 29k podia pesar 314 KB y obligaba a bajar hasta 16k.
      '-vbr',
      'constrained',
      '-ar',
      String(sampleRate),
      '-ac',
      '1',
      '-t',
      String(duration),
      '-f',
      'ogg',
      outputPath,
    ], Math.ceil(Math.max(120000, duration * 4000)))

    lastSize = fs.statSync(outputPath).size

    if (lastSize <= maxBytes) {
      const seconds = await probeDuration(outputPath)

      return {
        buffer: fs.readFileSync(outputPath),
        seconds: Math.max(1, Math.round(seconds)),
        kbps: bitrate,
      }
    }

    removeTempDir(outputPath)
  }

  throw codedError(
    'AUDIO_TOO_BIG',
    `El audio no baja de ${Math.round(maxBytes / 1024)} KB`,
  )
}

// Bitrate segun la duracion: los clips cortos pueden gastar mas; los largos se
// reparten el presupuesto de audio (~220 KB) para no ahogar al video.
// <=15 s: 64k | 16-25 s: 40k | 26-35 s: 32k | >35 s: dinamico (20-48k).
// `minKbps` sube el piso para el audio de un video casi estatico (nunca < 20k).
function audioBitrateFor(duration, budgetBytes = AUDIO_BUDGET_BYTES, minKbps = 12) {
  const seconds = Math.max(1, duration)
  const budgetKbps = Math.floor((budgetBytes * 8) / 1000 / seconds)
  let kbps

  if (seconds <= 15) {
    kbps = 64
  } else if (seconds <= 25) {
    kbps = 40
  } else if (seconds <= 35) {
    kbps = 32
  } else {
    kbps = Math.max(20, Math.min(48, Math.floor(((budgetBytes / 1024) * 8) / seconds)))
  }

  return Math.max(minKbps, Math.min(kbps, budgetKbps))
}

function audioBitrateAttempts(duration, budgetBytes = AUDIO_BUDGET_BYTES, minKbps = 12) {
  const start = audioBitrateFor(duration, budgetBytes, minKbps)
  return [start, ...AUDIO_BITRATES.filter((kbps) => kbps < start && kbps >= minKbps)]
}

// El video solo puede gastar lo que deja el audio ya codificado (menos margen).
function videoBudgetFor(audioBytes = 0) {
  const audio = Math.max(0, audioBytes)
  const margin = audio > 0 ? VIDEO_BUDGET_MARGIN : 0
  return Math.max(1, MAX_STICKER_BYTES - audio - margin)
}

let videoWebpEncoder = 'libwebp_anim'

async function encodeVideoWebp(
  input,
  { duration, fps, quality, size, start = 0, compressionLevel = WEBP_COMPRESSION_LEVEL },
) {
  fs.mkdirSync(config.paths.temp, { recursive: true })
  const tmp = fs.mkdtempSync(path.join(config.paths.temp, 'ss-webp-'))

  try {
    let inputPath = input
    if (typeof input !== 'string') {
      inputPath = path.join(tmp, 'input')
      fs.writeFileSync(inputPath, input)
    }

    const output = path.join(tmp, 'output.webp')
    // hqdn3d limpia el grano de la fuente comprimida antes de escalar (ahorra
    // peso en WebP); lanczos conserva detalle y cas define bordes/rostros.
    const filter = `[0:v]fps=${fps},hqdn3d=1.5:1.5:6:6,scale=${size}:${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}:${size},cas=0.45,format=rgba[out]`
    // execFile exige un entero: la duracion del audio puede ser decimal (235.333...).
    const timeout = Math.ceil(Math.max(120000, duration * 4000))
    const seek = start > 0 ? ['-ss', String(start)] : []
    const args = (encoder) => [
      '-v', 'error', '-y',
      ...seek,
      '-t', String(duration),
      '-i', inputPath,
      '-filter_complex', filter,
      '-map', '[out]',
      '-an', '-sn', '-dn',
      '-c:v', encoder,
      '-threads', '2',
      '-quality', String(quality),
      '-compression_level', String(compressionLevel),
      '-loop', '0',
      '-f', 'webp',
      output,
    ]

    try {
      await runFfmpeg(args(videoWebpEncoder), timeout)
    } catch (error) {
      if (
        videoWebpEncoder === 'libwebp_anim' &&
        /unknown encoder 'libwebp_anim'/i.test(String(error.stderr || error.message))
      ) {
        videoWebpEncoder = 'libwebp'
        await runFfmpeg(args(videoWebpEncoder), timeout)
      } else {
        throw error
      }
    }

    const raw = fs.readFileSync(output)
    const sticker = await new Exif({
      pack: config.pack,
      author: config.author,
      type: config.sticker.type,
    }).add(raw)

    return { sticker, isAnimated: true, width: size, height: size }
  } finally {
    removeTempDir(tmp)
  }
}

// Peso por segundo = intercepto + pendiente * calidad. Se mide con dos muestras
// cortas (calidad 30 y 15), asi el calculo se adapta al contenido del video.
async function measureQualityModel(input, duration, fps, start = 0) {
  const sampleSeconds = Math.min(SAMPLE_SECONDS, duration)
  const [qHigh, qLow] = CALIBRATION_QUALITIES
  const [high, low] = await Promise.all(
    CALIBRATION_QUALITIES.map((quality) =>
      encodeVideoWebp(input, {
        duration: sampleSeconds,
        fps,
        quality,
        size: CALIBRATION_SIZE,
        start,
      }),
    ),
  )

  const highRate = high.sticker.length / sampleSeconds
  const lowRate = low.sticker.length / sampleSeconds
  const slope = (highRate - lowRate) / (qHigh - qLow)
  const intercept = lowRate - slope * qLow

  return slope > 0.05 ? { slope, intercept } : null
}

// Busca la resolucion mas grande que quepa con una calidad decente; si el video
// es muy largo/dificil, baja resolucion antes que FPS para no perder fluidez.
function pickSettings(
  model,
  duration,
  sizes = RESOLUTIONS,
  minQuality = QUALITY_MIN,
  budgetBytes = MAX_STICKER_BYTES,
) {
  if (!model) {
    return { size: sizes.includes(CALIBRATION_SIZE) ? CALIBRATION_SIZE : sizes[0], quality: 25 }
  }

  const targetRate = (budgetBytes * SAFETY_MARGIN) / duration
  let decent = null
  let last = null

  for (const size of sizes) {
    const scale = (size / CALIBRATION_SIZE) ** 2
    const quality = (targetRate / scale - model.intercept) / model.slope

    if (quality >= QUALITY_GOOD) {
      return { size, quality: clampQuality(quality - 1, minQuality) }
    }

    if (quality >= QUALITY_FALLBACK && !decent) {
      decent = { size, quality: clampQuality(quality - 1, minQuality) }
    }

    if (quality >= minQuality) {
      last = { size, quality: clampQuality(quality - 1, minQuality) }
    }
  }

  return (
    decent ||
    last || { size: sizes[sizes.length - 1], quality: minQuality }
  )
}

// Codifica 4 s de muestra con los ajustes de un "piso" y estima si el video
// completo cabria. Sirve para no codificar entero lo que claramente no va a caber.
async function floorFits(input, duration, floor, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  const sampleSeconds = Math.min(SAMPLE_SECONDS, duration)
  let sample
  try {
    sample = await encodeVideoWebp(input, {
      duration: sampleSeconds,
      fps: floor.fps,
      quality: floor.quality,
      size: floor.size,
      start,
    })
  } catch {
    return true
  }

  const floorRate = sample.sticker.length / sampleSeconds
  const targetRate = (budgetBytes * SAFETY_MARGIN) / duration

  // 25% de colchon para no descartar por error de estimacion.
  return floorRate <= targetRate * 1.25
}

async function fitWebpAtFps(
  input,
  duration,
  fps,
  seed = null,
  sizes = RESOLUTIONS,
  minQuality = QUALITY_MIN,
  start = 0,
  budgetBytes = MAX_STICKER_BYTES,
) {
  let model = null
  try {
    model = await measureQualityModel(input, duration, fps, start)
  } catch (error) {
    console.log(`[SS] No pude medir el peso del video, uso ajustes fijos: ${error.message}`)
  }

  // Si venimos de un intento con mas FPS que no cupo, arrancamos directo con
  // esos mismos ajustes (al bajar FPS pesan menos) en vez de re-adivinar.
  let settings = seed
    ? { size: seed.size, quality: clampQuality(seed.quality, minQuality) }
    : pickSettings(model, duration, sizes, minQuality, budgetBytes)
  let lowest = null
  let lastError = null
  // Un intento por escalon de resolucion mas un par para bajar calidad al
  // mismo tamano antes de rendirse y pasar a menos FPS.
  const maxAttempts = sizes.length + 2

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let webp
    try {
      webp = await encodeVideoWebp(input, { duration, fps, start, ...settings })
    } catch (error) {
      lastError = error
      break
    }

    if (webp.sticker.length <= budgetBytes) {
      return { webp, duration, fps, ...settings }
    }

    console.log(
      `[SS] no cabe: fps=${fps} resolucion=${settings.size}px calidad=${settings.quality} peso=${webp.sticker.length} bytes`,
    )

    const actualRate = webp.sticker.length / duration
    if (!lowest || actualRate < lowest.rate) {
      lowest = { rate: actualRate, size: settings.size, quality: settings.quality, fps }
    }

    const targetRate = (budgetBytes * SAFETY_MARGIN) / duration
    let quality = minQuality

    if (model) {
      const scale = (settings.size / CALIBRATION_SIZE) ** 2
      const drop = (actualRate - targetRate) / (model.slope * scale)
      quality = Math.floor(settings.quality - Math.ceil(drop) - 1)
    } else {
      const ratio = webp.sticker.length / budgetBytes
      quality = Math.floor(settings.quality / ratio ** 0.7) - 2
    }

    quality = clampQuality(quality, minQuality)
    if (quality < settings.quality) {
      settings = { ...settings, quality }
      continue
    }

    const currentIndex = sizes.indexOf(settings.size)
    if (currentIndex < 0 || currentIndex + 1 >= sizes.length) break

    settings = { ...settings, size: sizes[currentIndex + 1] }
  }

  if (lastError) throw lastError

  const tooBig = codedError(
    'STICKER_TOO_BIG',
    `El sticker no baja de ${Math.round(budgetBytes / 1024)} KB sin recortar la duracion`,
  )
  // El punto mas liviano medido sirve para predecir si un FPS menor puede caber.
  if (lowest) tooBig.anchor = lowest
  throw tooBig
}

// Punto de partida para videos largos: evita probar FPS altos que nunca caben
// en menos de 1 MB. Respeta las escaleras cuando vienen de otro modo (p. ej. -c).
function longVideoProfile(duration, sizes, fpsSteps, minQuality) {
  const base =
    duration >= VERY_LONG_VIDEO_MIN_DURATION
      ? VERY_LONG_VIDEO_PROFILE
      : LONG_VIDEO_PROFILE
  const size = sizes.includes(base.size)
    ? base.size
    : sizes.reduce(
      (nearest, candidate) =>
        Math.abs(candidate - base.size) < Math.abs(nearest - base.size)
          ? candidate
          : nearest,
      sizes[0],
    )
  const fps = fpsSteps.includes(base.fps)
    ? base.fps
    : fpsSteps.find((value) => value <= base.fps) || fpsSteps[fpsSteps.length - 1]

  return { fps, size, quality: clampQuality(base.quality, minQuality) }
}

// Rescate obligatorio antes de rendirse: al piso normal (192 px / 8 fps /
// calidad 8). En el tramo 25-39 s el perfil arranca en 224 px/10 fps y antes solo
// hacia dos pasadas ahi; si la segunda seguia pasada de peso, abortaba sin probar
// el piso. Respeta las escaleras cuando vienen de otro modo (p. ej. -c).
function longVideoRescue(sizes, minQuality, fpsSteps) {
  const size = sizes.includes(NORMAL_FLOOR.size)
    ? NORMAL_FLOOR.size
    : sizes[sizes.length - 1]
  const fps = fpsSteps.includes(MIN_FALLBACK_FPS)
    ? MIN_FALLBACK_FPS
    : fpsSteps[fpsSteps.length - 1]

  return { size, fps, quality: clampQuality(QUALITY_MIN, minQuality) }
}

// Videos largos: como maximo 2 codificaciones completas. La primera usa el
// perfil realista; si se pasa, la regla de tres (budget/peso) da en un paso la
// calidad (o el tamano) que sí cabe, sin bajar segundo a segundo. Si aun asi no
// cabe, se hace un rescate al piso y, como ultimo recurso, se recorta el video
// (el audio del sound sticker se codifica aparte y sigue completo).
export async function fitWebpLong(
  input,
  duration,
  start,
  budgetBytes,
  sizes,
  minQuality,
  fpsSteps,
  encode = encodeVideoWebp,
) {
  const profile = longVideoProfile(duration, sizes, fpsSteps, minQuality)
  let settings = { size: profile.size, quality: profile.quality }
  let last = null

  // Dos pasadas: el perfil realista y, si no cabe, el ajuste que sale de la
  // regla de tres (budget/peso). Si ya no se puede bajar mas, se pasa al rescate.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const webp = await encode(input, {
      duration,
      fps: profile.fps,
      start,
      ...settings,
    })
    last = { webp, duration, fps: profile.fps, ...settings }

    if (webp.sticker.length <= budgetBytes) {
      return attempt === 0
        ? fillRemainingBudget(input, last, { start, budgetBytes })
        : last
    }

    console.log(
      `[SS] no cabe: fps=${profile.fps} resolucion=${settings.size}px calidad=${settings.quality} peso=${webp.sticker.length} bytes`,
    )

    const factor = budgetBytes / webp.sticker.length
    const quality = clampQuality(
      Math.floor(settings.quality * factor) - 1,
      minQuality,
    )

    if (quality >= settings.quality) {
      const index = sizes.indexOf(settings.size)
      if (index < 0 || index + 1 >= sizes.length) break
      settings = { size: sizes[index + 1], quality: minQuality }
    } else {
      settings = { ...settings, quality }
    }
  }

  // Rescate obligatorio: nunca se aborta sin probar el piso (192 px / 8 fps).
  const rescue = longVideoRescue(sizes, minQuality, fpsSteps)
  const alreadyAtRescue =
    profile.fps <= rescue.fps &&
    settings.size <= rescue.size &&
    settings.quality <= rescue.quality

  if (!alreadyAtRescue) {
    console.log(
      `[SS] rescate: fps=${rescue.fps} resolucion=${rescue.size}px calidad=${rescue.quality}`,
    )
    const webp = await encode(input, {
      duration,
      fps: rescue.fps,
      start,
      size: rescue.size,
      quality: rescue.quality,
    })
    last = { webp, duration, fps: rescue.fps, ...rescue }

    if (webp.sticker.length <= budgetBytes) return last

    console.log(
      `[SS] no cabe ni en el rescate: fps=${rescue.fps} resolucion=${rescue.size}px calidad=${rescue.quality} peso=${webp.sticker.length} bytes`,
    )
  }

  // El tramo 25-39 s no tiene recorte en el llamador: si ni el piso cabe, se
  // recorta aqui con el peso real medido. El audio se codifica aparte y sigue
  // completo; solo se acorta el video.
  if (duration < VERY_LONG_VIDEO_MIN_DURATION) {
    let seconds = duration

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const rate = last.webp.sticker.length / seconds
      const next = Math.floor((budgetBytes * SAFETY_MARGIN) / rate)
      if (!(next >= 1) || next >= seconds) break

      seconds = next
      const webp = await encode(input, {
        duration: seconds,
        fps: rescue.fps,
        start,
        size: rescue.size,
        quality: rescue.quality,
      })
      last = { webp, duration: seconds, fps: rescue.fps, ...rescue }

      if (webp.sticker.length <= budgetBytes) {
        console.log(
          `[SS] recorte: ${seconds}s a fps=${rescue.fps} resolucion=${rescue.size}px calidad=${rescue.quality} peso=${webp.sticker.length} bytes (el audio sigue completo)`,
        )
        return last
      }
    }
  }

  const tooBig = codedError(
    'STICKER_TOO_BIG',
    `El sticker no baja de ${Math.round(budgetBytes / 1024)} KB sin recortar la duracion`,
  )
  tooBig.anchor = {
    rate: last.webp.sticker.length / last.duration,
    size: last.size,
    quality: last.quality,
    fps: last.fps,
  }
  throw tooBig
}

// Cuando el ajuste final deja mucho presupuesto sin usar (p. ej. el piso de
// 192px/calidad 8 pesa 651 KB de ~950 KB), ese espacio se cambia por nitidez
// con un solo reintento directo en vez de una escalera de 4-6 codificaciones.
async function fillRemainingBudget(input, fit, options = {}) {
  const start = options.start || 0
  const limit = Math.min(options.budgetBytes || MAX_STICKER_BYTES, MAX_STICKER_BYTES)
  const currentBytes = fit.webp.sticker.length

  if (currentBytes >= limit - FILL_MIN_FREE_BYTES) return fit

  const { duration, fps } = fit
  // En clips largos el nivel 6 tarda muchisimo: se reserva para cortos o bucles.
  const compressionLevel =
    duration > SLOW_COMPRESSION_MAX_DURATION
      ? WEBP_COMPRESSION_LEVEL
      : FILL_COMPRESSION_LEVEL
  const quality = Math.min(
    FILL_MAX_QUALITY,
    Math.round(fit.quality * (limit / currentBytes)),
  )

  if (quality <= fit.quality) return fit

  let webp
  try {
    webp = await encodeVideoWebp(input, {
      duration,
      fps,
      start,
      size: fit.size,
      quality,
      compressionLevel,
    })
  } catch {
    return fit
  }

  if (webp.sticker.length > limit) return fit

  console.log(
    `[SS] mejora nitidez: calidad=${quality} resolucion=${fit.size}px peso=${webp.sticker.length} bytes`,
  )

  return { webp, duration, fps, size: fit.size, quality }
}

// Escalera extendida: solo para el intento de duracion completa. Baja mas la
// resolucion, los FPS y la calidad antes de aceptar recortar a 30 s.
function fitWebpExtended(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  console.log(
    `[SS] modo duracion completa: probando hasta ${EXTENDED_FLOOR.size}px/${EXTENDED_FLOOR.fps}fps/calidad ${EXTENDED_FLOOR.quality}`,
  )
  return fitWebp(input, duration, sourceFps, {
    sizes: EXTENDED_RESOLUTIONS,
    minQuality: EXTENDED_QUALITY_MIN,
    fpsSteps: EXTENDED_FPS_STEPS,
    start,
    budgetBytes,
  })
}

// Piso extendido: baja mas la resolucion, los FPS y la calidad. Se usa cuando la
// escalera normal no alcanza y aun se quiere conservar la duracion completa.
async function fitExtendedDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  if (!(await floorFits(input, duration, EXTENDED_FLOOR, start, budgetBytes))) {
    throw codedError(
      'STICKER_TOO_BIG',
      'La duracion completa no cabe ni con la calidad minima',
    )
  }

  return fitWebpExtended(input, duration, sourceFps, start, budgetBytes)
}

// Sin bucle detectado, conservar minutos enteros obliga a bajar a 144 px y se ve
// borroso. Aqui se busca por biseccion el tramo mas largo que todavia entra con
// la escalera normal (192 px / 8 fps / calidad 8 como piso) y se codifica ese.
// La muestra de 4 s puede ser mas liviana que el video completo, asi que si el
// tramo elegido no cabe se reajusta con el peso real y se reintenta.
async function fitCeilingDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  let low = Math.min(duration, FALLBACK_DURATION)
  let high = duration

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const middle = (low + high) / 2
    if (await floorFits(input, middle, NORMAL_FLOOR, start, budgetBytes)) low = middle
    else high = middle
  }

  let seconds = Math.max(1, Math.floor(low))

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fit = await fitWebp(input, seconds, sourceFps, { start, budgetBytes })
      console.log(
        `[SS] sin bucle: conservo ${seconds}s de video a calidad normal en vez de ${duration.toFixed(2)}s borroso (el audio sigue completo; -c fuerza la duracion completa)`,
      )
      return fit
    } catch (error) {
      if (error?.code !== 'STICKER_TOO_BIG' || seconds <= FALLBACK_DURATION) throw error

      const rate = error.anchor?.rate
      const next = rate
        ? Math.floor((budgetBytes * SAFETY_MARGIN) / rate)
        : Math.floor(seconds * 0.75)
      seconds = Math.max(FALLBACK_DURATION, Math.min(seconds - 1, next))
      console.log(`[SS] el tramo de ${low.toFixed(0)}s no cabia; reajusto a ${seconds}s`)
    }
  }

  throw codedError('STICKER_TOO_BIG', 'El tramo no cabe con buena calidad')
}

// Intenta conservar el video completo: primero la escalera normal y, si no
// alcanza, el piso extendido (128 px / 4 fps / calidad 4).
async function fitFullDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  if (await floorFits(input, duration, NORMAL_FLOOR, start, budgetBytes)) {
    try {
      return await fitWebp(input, duration, sourceFps, { start, budgetBytes })
    } catch (error) {
      if (error?.code !== 'STICKER_TOO_BIG') throw error
    }
  } else {
    console.log('[SS] la escalera normal no alcanza; pruebo el piso extendido')
  }

  return fitExtendedDuration(input, duration, sourceFps, start, budgetBytes)
}

// Intenta la duracion completa con la escalera normal. Si el piso normal no
// alcanza, se rinde rapido para que el llamador pruebe la escalera extendida.
async function fitNormalDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
  if (!(await floorFits(input, duration, NORMAL_FLOOR, start, budgetBytes))) {
    throw codedError(
      'STICKER_TOO_BIG',
      'La duracion completa no cabe ni con la calidad minima',
    )
  }

  return fitWebp(input, duration, sourceFps, { start, budgetBytes })
}

// Intenta la duracion completa del video; si no cabe en peso, reintenta
// recortado a 30 s (el comportamiento anterior) antes de darlo por imposible.
async function fitWebpWithFallback(input, sourceDuration, sourceFps = 0, options = {}) {
  const duration = Math.max(1, sourceDuration)
  const start = Number(options.start) > 0 ? Number(options.start) : 0
  const budgetBytes = options.budgetBytes || MAX_STICKER_BYTES

  try {
    if (duration > FALLBACK_DURATION) {
      return options.prioritizeDuration
        ? await fitFullDuration(input, duration, sourceFps, start, budgetBytes)
        : await fitNormalDuration(input, duration, sourceFps, start, budgetBytes)
    }

    return await fitWebp(input, duration, sourceFps, { start, budgetBytes })
  } catch (error) {
    if (error?.code !== 'STICKER_TOO_BIG' || duration <= FALLBACK_DURATION) throw error

    const fallback = Math.max(1, Math.min(sourceDuration, FALLBACK_DURATION))
    console.log(
      `[SS] no cupo a ${duration.toFixed(2)}s, reintento a ${fallback.toFixed(2)}s`,
    )
    return await fitWebp(input, fallback, sourceFps, { start, budgetBytes })
  }
}

// Se prefiere mas FPS, pero si el peso no cabe se baja FPS antes que fallar;
// la fluidez mejora siempre que quepa, y nunca se rompen videos que si cabian.
// Un video largo y pesado puede no caber ni a 15 fps: se baja hasta el piso.
async function fitWebp(input, maxDuration, sourceFps = 0, options = {}) {
  const duration = Math.max(1, maxDuration)
  const sizes = options.sizes || RESOLUTIONS
  const minQuality = options.minQuality ?? QUALITY_MIN
  const start = Number(options.start) > 0 ? Number(options.start) : 0
  const budgetBytes = options.budgetBytes || MAX_STICKER_BYTES
  const fps = stickerFps(sourceFps, duration)
  const fpsSteps = options.fpsSteps
    ? [...new Set(options.fpsSteps)].filter((value) => value > 0).sort((a, b) => b - a)
    : [fps, 20, 15, 12, MIN_SOURCE_FPS, MIN_FALLBACK_FPS]
      .filter((value, index, list) => value <= fps && value > 0 && list.indexOf(value) === index)
      .sort((a, b) => b - a)

  if (fpsSteps.length === 0) fpsSteps.push(fps)

  // Videos largos con la escalera normal: arranque realista y maximo 2 pasadas.
  if (duration >= LONG_VIDEO_MIN_DURATION && !options.sizes && !options.fpsSteps) {
    return fitWebpLong(
      input,
      duration,
      start,
      budgetBytes,
      sizes,
      minQuality,
      fpsSteps,
    )
  }

  let lastTooBig = null
  let anchor = null
  const floorSize = sizes[sizes.length - 1]

  for (const attemptFps of fpsSteps) {
    // Si el intento anterior ya toco el piso y aun asi no cupo, estimamos con el
    // peso real si este FPS mas bajo puede caber. Evita volver a codificar el
    // video entero solo para comprobarlo.
    if (
      anchor &&
      anchor.fps > attemptFps &&
      anchor.size === floorSize &&
      anchor.quality <= minQuality
    ) {
      const predictedRate = anchor.rate * (attemptFps / anchor.fps)
      const predictedBytes = predictedRate * duration
      // Solo se descarta si aun con el 3% de error de estimacion se pasaria.
      if (predictedBytes > budgetBytes * 1.03) {
        console.log(
          `[SS] salto fps=${attemptFps}: seguiria pesando ~${Math.round(predictedBytes / 1024)} KB`,
        )
        continue
      }
    }

    const seed =
      anchor && anchor.fps > attemptFps
        ? { size: anchor.size, quality: anchor.quality }
        : null

    try {
      const fit = await fitWebpAtFps(
        input,
        duration,
        attemptFps,
        seed,
        sizes,
        minQuality,
        start,
        budgetBytes,
      )
      return await fillRemainingBudget(input, fit, { start, budgetBytes })
    } catch (error) {
      if (error?.code !== 'STICKER_TOO_BIG') throw error
      lastTooBig = error
      if (error.anchor) anchor = error.anchor
    }
  }

  throw lastTooBig
}

// Ajusta el rango pedido a lo que existe en el video. Si solo dieron inicio,
// termina donde acaba el video. Un rango vacio o invertido es un error claro.
function clipWindow(sourceDuration, options = {}) {
  const total = Number(sourceDuration) || 0
  let start = Number(options.start)
  let end = Number(options.end)

  if (!Number.isFinite(start) || start < 0) start = 0
  if (!Number.isFinite(end) || end <= 0) end = total

  // Se recorta al video en vez de fallar: ".ss 10" en un video de 8 s deja 0 s,
  // pero ".ss 500" en un video de 600 s simplemente empieza en 500 y va al final.
  start = Math.min(start, total)
  end = Math.min(end, total)

  if (!(end > start)) {
    throw codedError(
      'BAD_RANGE',
      `El rango ${start}s-${end}s no es valido para un video de ${total.toFixed(1)}s`,
    )
  }

  return { start, duration: end - start }
}

// Muchos videos repiten el mismo tramo una y otra vez (sobre todo los que salen
// de TikTok/YouTube). En el sticker sobra con un ciclo: WhatsApp lo repite solo.
// Si el analisis falla, se mantiene el comportamiento anterior (video completo).
async function detectLoop(inputPath, clip) {
  if (config.soundSticker?.loopTrim === false) return { loop: null, almostStatic: false }

  try {
    const result = await analyzeVideoLoop(inputPath, {
      start: clip.start,
      duration: clip.duration,
    })

    // El detector avisa cuando el video no se mueve: no hay bucle que buscar,
    // pero el llamador puede tratarlo como foto + audio.
    if (result?.almostStatic) return { loop: null, almostStatic: true }

    return { loop: result || null, almostStatic: false }
  } catch (error) {
    console.log(`[SS] no pude analizar el bucle del video: ${error.message}`)
    return { loop: null, almostStatic: false }
  }
}

function loopVideoDuration(loop, fallback) {
  if (!loop) return fallback
  return Math.min(fallback, Math.max(1, loop.videoDuration))
}

export async function buildAnimatedSticker(video, options = {}) {
  if (!video || video.length === 0) {
    throw codedError('EMPTY', 'El video esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-silent-'))

  try {
    const inputPath = path.join(dir, 'input')
    fs.writeFileSync(inputPath, video)

    const info = await probe(inputPath)

    if (!info.hasVideo) {
      throw codedError('NO_VIDEO', 'El archivo no es un video')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del video')
    }

    const clip = clipWindow(info.duration, options)
    const { loop } = await detectLoop(inputPath, clip)
    const videoDuration = loopVideoDuration(loop, clip.duration)
    // El sub-clip puede empezar despues de la intro; el audio (si hay) no se mueve.
    const videoStart = clip.start + (loop?.videoStart || 0)

    if (loop) {
      console.log(
        `[SS] bucle detectado: ${loop.loopSeconds.toFixed(2)}s x${loop.cycles.toFixed(1)}; video ${clip.duration.toFixed(2)}s -> ${videoDuration.toFixed(2)}s`,
      )
    }

    const fit = await fitWebpWithFallback(inputPath, videoDuration, info.fps, {
      ...options,
      start: videoStart,
    })
    const webp = fit.webp

    logSticker({
      duration: fit.duration,
      fps: fit.fps,
      quality: fit.quality,
      size: fit.size,
      bytes: webp.sticker.length,
    })

    return {
      sticker: webp.sticker,
      isAnimated: true,
      width: webp.width,
      height: webp.height,
    }
  } finally {
    removeTempDir(dir)
  }
}

export async function buildSoundSticker(video, options = {}) {
  if (!video || video.length === 0) {
    throw codedError('EMPTY', 'El video esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-'))

  try {
    const inputPath = path.join(dir, 'input')
    fs.writeFileSync(inputPath, video)

    const info = await probe(inputPath)

    if (!info.hasVideo) {
      throw codedError('NO_VIDEO', 'El archivo no es un video')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del video')
    }

    const clip = clipWindow(info.duration, options)
    const start = clip.start

    // Si el fin pedido supera lo que dura el video, el audio no puede llegar
    // hasta ahi: dejarlo en el log evita que parezca que el rango se ignoro.
    const requestedEnd = Number(options.end)
    if (Number.isFinite(requestedEnd) && requestedEnd > clip.start + clip.duration + 0.05) {
      console.log(
        `[SS] pediste audio hasta ${requestedEnd.toFixed(2)}s pero el video dura ${info.duration.toFixed(2)}s: solo hay ${clip.duration.toFixed(2)}s desde ${clip.start.toFixed(2)}s`,
      )
    }

    // Si el video repite un tramo, se codifica solo la intro + un ciclo. El
    // sticker se repite en WhatsApp mientras el audio sigue completo.
    const { loop, almostStatic } = await detectLoop(inputPath, clip)
    const videoDuration = loopVideoDuration(loop, clip.duration)
    // En un sub-clip el video empieza en el ciclo repetido, pero el audio se
    // codifica completo desde el inicio del tramo pedido.
    const videoStart = start + (loop?.videoStart || 0)
    // Un video casi estatico es, en la practica, una foto: el audio puede usar
    // todo el presupuesto del sticker estatico (~950 KB) en vez del 25% del
    // animado, y se conservan varios minutos en vez de recortar a ~2 min.
    const staticPlan = almostStatic ? almostStaticPlan(clip.duration) : null
    let audioDuration = clip.duration

    if (loop) {
      console.log(
        `[SS] bucle detectado: ${loop.loopSeconds.toFixed(2)}s x${loop.cycles.toFixed(1)}; video ${clip.duration.toFixed(2)}s -> ${videoDuration.toFixed(2)}s (audio completo ${audioDuration.toFixed(2)}s)`,
      )
    }

    const maxAudioSeconds = staticPlan ? staticPlan.seconds : MAX_FULL_AUDIO_SECONDS
    if (audioDuration > maxAudioSeconds) {
      console.log(
        `[SS] el audio supera el presupuesto del sticker; se recorta a ${maxAudioSeconds}s`,
      )
      audioDuration = maxAudioSeconds
    }

    // El audio se codifica primero: su peso se descuenta del limite antes de
    // comprimir el video, asi el bucle de compresion sabe exactamente cuanto
    // puede gastar y sube resolucion/FPS en vez de quedarse en el piso.
    // Se conserva completo: que el video sea mas corto no lo toca.
    const audioBudget = staticPlan ? staticPlan.audioBudget : AUDIO_BUDGET_BYTES
    const audioMinKbps = staticPlan ? staticPlan.audioMinKbps : 12
    const encoded = info.hasAudio
      ? await encodeAudio(
        inputPath,
        audioDuration,
        dir,
        audioBitrateAttempts(audioDuration, audioBudget, audioMinKbps),
        start,
        audioBudget,
      )
      : null
    const videoBudget = videoBudgetFor(encoded ? encoded.buffer.length : 0)

    let fit
    if (staticPlan) {
      // Sin movimiento no se codifica video: un solo fotograma en HD como sticker
      // estatico. El audio ya se llevo el presupuesto completo.
      const frame = await extractFrame(inputPath, videoStart, dir, staticPlan.frame.size)
      const webp = await buildWebp(
        frame,
        Math.max(1, audioDuration),
        1,
        staticPlan.frame.quality,
        MAX_STICKER_BYTES,
      )
      fit = {
        webp,
        duration: 0.1,
        fps: 1,
        quality: staticPlan.frame.quality,
        size: staticPlan.frame.size,
      }
    } else {
      try {
        if (videoDuration > FALLBACK_DURATION) {
          fit = options.prioritizeDuration
            ? await fitFullDuration(inputPath, videoDuration, info.fps, videoStart, videoBudget)
            : await fitNormalDuration(inputPath, videoDuration, info.fps, videoStart, videoBudget)
        } else {
          fit = await fitWebp(inputPath, videoDuration, info.fps, {
            start: videoStart,
            budgetBytes: videoBudget,
          })
        }
      } catch (error) {
        if (error?.code !== 'STICKER_TOO_BIG' || videoDuration <= FALLBACK_DURATION) throw error

        // Sin bucle, el video completo solo cabe bajando muchisimo la calidad y se
        // ve borroso. Se prefiere conservar el mayor tramo que si entre a la
        // escalera normal: el audio sigue completo y el sticker se ve bien.
        // Con -c se mantiene la duracion completa aunque se vea con menos calidad.
        if (!options.prioritizeDuration) {
          try {
            fit = await fitCeilingDuration(
              inputPath,
              videoDuration,
              info.fps,
              videoStart,
              videoBudget,
            )
          } catch (ceilingError) {
            if (ceilingError?.code !== 'STICKER_TOO_BIG') throw ceilingError
          }
        }

        if (!fit) {
          const fallback = Math.max(1, Math.min(videoDuration, FALLBACK_DURATION))
          console.log(
            `[SS] el video no cupo a ${videoDuration.toFixed(2)}s, reintento a ${fallback.toFixed(2)}s (el audio sigue completo)`,
          )
          fit = await fitWebp(inputPath, fallback, info.fps, {
            start: videoStart,
            budgetBytes: videoBudget,
          })
        }
      }
    }

    const webp = fit.webp

    if (encoded && audioDuration - encoded.seconds > 1) {
      console.log(
        `[SS] el audio del video solo tenia ${encoded.seconds}s de los ${audioDuration.toFixed(2)}s pedidos`,
      )
    }

    logSticker({
      duration: fit.duration,
      fps: fit.fps,
      quality: fit.quality,
      size: fit.size,
      bytes: webp.sticker.length,
      audioSeconds: encoded ? encoded.seconds : 0,
      audioBytes: encoded ? encoded.buffer.length : 0,
      audioKbps: encoded ? encoded.kbps : 0,
    })

    return {
      sticker: webp.sticker,
      isAnimated: webp.isAnimated,
      width: webp.width,
      height: webp.height,
      audio: encoded ? encoded.buffer : null,
      seconds: encoded ? encoded.seconds : 0,
      duration: fit.duration,
      audioDuration,
      loopDetected: Boolean(loop),
    }
  } finally {
    removeTempDir(dir)
  }
}

export async function buildStaticSoundSticker(image, audio) {
  if (!image || image.length === 0) {
    throw codedError('EMPTY_IMAGE', 'La foto esta vacia')
  }

  if (!audio || audio.length === 0) {
    throw codedError('EMPTY_AUDIO', 'El audio esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-'))

  try {
    const audioPath = path.join(dir, 'audio')
    fs.writeFileSync(audioPath, audio)

    const info = await probe(audioPath)

    if (!info.hasAudio) {
      throw codedError('NO_AUDIO', 'El archivo no tiene audio')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del audio')
    }

    const duration = Math.max(1, Math.min(info.duration, MAX_STATIC_AUDIO_DURATION))
    const webp = await buildWebp(image, duration, TARGET_STICKER_FPS, 70, MAX_STICKER_BYTES)
    const audioParts = await encodeAudio(
      audioPath,
      duration,
      dir,
      audioBitrateAttempts(duration, MAX_AUDIO_BYTES),
    )

    console.log(
      `[SS] duracion=${duration.toFixed(2)}s bitrate=${audioParts.kbps}k pesoAudio=${audioParts.buffer.length} bytes`,
    )

    return {
      sticker: webp.sticker,
      isAnimated: Boolean(webp.isAnimated),
      width: webp.width,
      height: webp.height,
      audio: audioParts.buffer,
      seconds: audioParts.seconds,
      duration,
    }
  } finally {
    removeTempDir(dir)
  }
}

function logSticker({
  duration,
  fps,
  quality,
  size,
  bytes,
  audioSeconds = 0,
  audioBytes = 0,
  audioKbps = 0,
}) {
  const audioSize = audioBytes
    ? `${Math.round(audioBytes / 1024)}KB${audioKbps ? ` @ ${audioKbps}k mono` : ''}`
    : ''
  const audio = audioSeconds ? ` audio=${audioSeconds}s${audioSize ? `(${audioSize})` : ''}` : ''
  console.log(
    `[SS] duracion=${duration.toFixed(2)}s${audio} fps=${fps} calidad=${quality} resolucion=${size}px peso=${bytes} bytes`,
  )
}

// --- Lectura de Sound Stickers -------------------------------------------
// Baileys 7.0.2 no conoce los campos de sound sticker: el audio viaja en
// StickerMessage.26 y el sticker con sonido dentro de Message.134
// (audioStickerMessage, campo 1 -> Message -> stickerMessage -> audio).
// Al decodificar se perdian, asi que un sticker con sonido citado llegaba como
// un mensaje vacio y .mp3 no encontraba media. Estos helpers leen los bytes
// crudos y recuperan el AudioMessage embebido.

function readVarint(buffer, offset) {
  let value = 0
  let multiplier = 1
  let position = offset

  while (position < buffer.length) {
    const byte = buffer[position++]
    value += (byte & 0x7f) * multiplier
    if ((byte & 0x80) === 0) return { value, position }
    multiplier *= 128
    if (multiplier > Number.MAX_SAFE_INTEGER) return null
  }

  return null
}

function scanProtoFields(buffer) {
  const fields = []
  let offset = 0

  while (offset < buffer.length) {
    const key = readVarint(buffer, offset)
    if (!key) break

    const field = Math.floor(key.value / 8)
    const wireType = key.value % 8
    offset = key.position

    if (wireType === 0) {
      const value = readVarint(buffer, offset)
      if (!value) break
      offset = value.position
    } else if (wireType === 1) {
      offset += 8
    } else if (wireType === 2) {
      const length = readVarint(buffer, offset)
      if (!length) break

      const start = length.position
      const end = start + length.value
      if (end > buffer.length) break

      fields.push({ field, wireType, bytes: buffer.subarray(start, end) })
      offset = end
    } else if (wireType === 5) {
      offset += 4
    } else {
      // Grupos (3/4) no se usan en mensajes de WhatsApp.
      break
    }

    if (offset > buffer.length) break
  }

  return fields
}

function fieldBytes(fields, field) {
  return fields.find((entry) => entry.field === field && entry.wireType === 2)?.bytes || null
}

// Devuelve los bytes del AudioMessage embebido en un Message crudo, ya sea el
// sticker normal (Message.26 -> StickerMessage.26) o el sound sticker de
// WhatsApp (Message.134 -> campo 1 -> Message.stickerMessage -> audio).
export function soundStickerAudioBytes(raw) {
  if (!raw || typeof raw.length !== 'number') return null

  const top = scanProtoFields(raw)
  const sticker = fieldBytes(top, 26)
  const audio = sticker ? fieldBytes(scanProtoFields(sticker), 26) : null
  if (audio) return audio

  const wrapper = fieldBytes(top, 134)
  if (!wrapper) return null

  const innerMessage = fieldBytes(scanProtoFields(wrapper), 1)
  return innerMessage ? soundStickerAudioBytes(innerMessage) : null
}

// El servidor puede devolver solo el envoltorio 134 (sin el sticker en el
// campo 26): se reconstruye el StickerMessage desde ahi.
function stickerBytesFromAudioWrapper(raw) {
  const top = scanProtoFields(raw)
  if (fieldBytes(top, 26)) return null

  const wrapper = fieldBytes(top, 134)
  if (!wrapper) return null

  const innerMessage = fieldBytes(scanProtoFields(wrapper), 1)
  return innerMessage ? fieldBytes(scanProtoFields(innerMessage), 26) : null
}

// Rellena message.stickerMessage (y su audioMessage) a partir de los bytes
// crudos ya decodificados por Baileys. No rompe si el sticker es raro.
export function attachSoundStickerAudio(message, raw, protoModule = proto) {
  if (!message) return message

  try {
    if (!message.stickerMessage) {
      const stickerBytes = stickerBytesFromAudioWrapper(raw)
      if (stickerBytes) {
        message.stickerMessage = protoModule.Message.StickerMessage.decode(stickerBytes)
      }
    }

    if (message.stickerMessage && !message.stickerMessage.audioMessage) {
      const audioBytes = soundStickerAudioBytes(raw)
      if (audioBytes) {
        message.stickerMessage.audioMessage = protoModule.Message.AudioMessage.decode(audioBytes)
      }
    }
  } catch {
    // Un sticker con un formato inesperado no debe tumbar la decodificacion.
  }

  return message
}

let protoPatched = false

export function patchSoundStickerProto(protoModule = proto) {
  if (protoPatched) return

  const Message = protoModule.Message
  const originalMessageEncode = Message.encode
  const originalMessageDecode = Message.decode
  const originalStickerEncode = Message.StickerMessage.encode

  Message.StickerMessage.encode = function encodeStickerWithAudio(m, w) {
    w = originalStickerEncode(m, w)

    if (m?.audioMessage != null) {
      w.uint32(210).fork()
      Message.AudioMessage.encode(m.audioMessage, w).ldelim()
    }

    return w
  }

  Message.encode = function encodeWithSoundSticker(m, w) {
    if (m?.stickerMessage?.audioMessage != null) {
      const { stickerMessage, ...rest } = m
      w = originalMessageEncode(rest, w)
      w.uint32(1074).fork()
      w.uint32(10).fork()
      originalMessageEncode({ stickerMessage }, w).ldelim()
      return w.ldelim()
    }

    return originalMessageEncode(m, w)
  }

  // Sin esto, Baileys descarta el audio del sticker al decodificar y el comando
  // .mp3 (o una cita en lenguaje natural) no encuentra nada que extraer.
  Message.decode = function decodeWithSoundSticker(r, l, e) {
    let raw = null

    try {
      if (r && typeof r === 'object' && r.buf && typeof r.pos === 'number') {
        const start = r.pos
        const end = l === undefined ? r.len : start + l
        raw = r.buf.subarray(start, end)
      } else if (r instanceof Uint8Array) {
        raw = l === undefined ? r : r.subarray(0, l)
      }
    } catch {
      raw = null
    }

    const message = originalMessageDecode(r, l, e)
    return raw ? attachSoundStickerAudio(message, raw, protoModule) : message
  }

  protoPatched = true
}

export async function sendSoundSticker(sock, jid, parts) {
  if (!parts.audio || parts.audio.length === 0) {
    return sendTracked(sock, jid, {
      sticker: parts.sticker,
      isAnimated: Boolean(parts.isAnimated),
      width: parts.width,
      height: parts.height,
    })
  }

  patchSoundStickerProto()

  const upload = { upload: sock.waUploadToServer }
  const [stickerMedia, audioMedia] = await Promise.all([
    prepareWAMessageMedia(
      {
        sticker: parts.sticker,
        isAnimated: Boolean(parts.isAnimated),
        width: parts.width,
        height: parts.height,
      },
      upload,
    ),
    prepareWAMessageMedia(
      {
        audio: parts.audio,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: false,
        seconds: parts.seconds,
      },
      upload,
    ),
  ])

  const message = generateWAMessageFromContent(
    jid,
    { stickerMessage: stickerMedia.stickerMessage },
    { userJid: sock.user?.id },
  )

  message.message.stickerMessage.audioMessage = audioMedia.audioMessage

  await sock.relayMessage(jid, message.message, { messageId: message.key.id })
  rememberSent(message)

  return message
}
