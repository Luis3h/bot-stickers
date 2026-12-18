import fs from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { Exif } from 'wa-sticker-formatter'
import config from '../../config.js'
import { perfStage } from '../perf.js'
import { removeTempDir } from '../temp.js'
import {
  CALIBRATION_QUALITIES,
  CALIBRATION_SIZE,
  EXTENDED_FLOOR,
  EXTENDED_FPS_STEPS,
  EXTENDED_QUALITY_MIN,
  EXTENDED_RESOLUTIONS,
  FALLBACK_DURATION,
  FILL_COMPRESSION_LEVEL,
  FILL_EARLY_EXIT_RATIO,
  FILL_MAX_QUALITY,
  FILL_MIN_FREE_BYTES,
  LONG_VIDEO_MIN_DURATION,
  LONG_VIDEO_PROFILE,
  MAX_QUALITY,
  MAX_STICKER_BYTES,
  MEDIUM_VIDEO_FPS,
  MEDIUM_VIDEO_MAX_DURATION,
  MIN_FALLBACK_FPS,
  MIN_SOURCE_FPS,
  NORMAL_FLOOR,
  QUALITY_FALLBACK,
  QUALITY_GOOD,
  QUALITY_MIN,
  RESOLUTIONS,
  SAFETY_MARGIN,
  SAMPLE_SECONDS,
  SEARCH_ENCODE_TIMEOUT_MS,
  SHORT_VIDEO_FPS,
  SHORT_VIDEO_MAX_DURATION,
  SLOW_COMPRESSION_MAX_DURATION,
  TARGET_STICKER_FPS,
  VERY_LONG_VIDEO_MIN_DURATION,
  VERY_LONG_VIDEO_PROFILE,
  WEBP_COMPRESSION_LEVEL,
} from './constants.js'
import { codedError, runFfmpeg, webpFrameCount } from './media.js'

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
let videoWebpEncoder = 'libwebp_anim'

// Cache de encodes identicos dentro de una misma ejecucion: mismo archivo de
// entrada y mismos ajustes devuelven el mismo WebP. Vive en AsyncLocalStorage
// para no mezclar dos .ss concurrentes y se vacia al terminar.
const encodeCache = new AsyncLocalStorage()

export async function withEncodeCache(task) {
  const cache = new Map()

  return encodeCache.run(cache, async () => {
    try {
      return await task()
    } finally {
      cache.clear()
    }
  })
}

function cacheKeyOf(input, settings) {
  if (typeof input !== 'string') return null
  return [
    input,
    settings.duration,
    settings.fps,
    settings.quality,
    settings.size,
    settings.start,
    settings.compressionLevel,
  ].join('|')
}

// Un WebP de un solo fotograma con audio se ve como una foto: si el video
// tenia movimiento, es un fallo silencioso. Se reintenta a mas fps y, si aun
// asi no hay animacion, se falla en vez de enviarlo.
export async function ensureAnimatedWebp(encodeOnce, settings = {}) {
  const first = await encodeOnce(settings)
  if (webpFrameCount(first) > 1) return first

  const retryFps = Math.max(MIN_FALLBACK_FPS, Math.round((settings.fps || 0) * 2))
  if (retryFps > (settings.fps || 0)) {
    console.log(
      `[SS] el webp salio con 1 fotograma (fps=${settings.fps}); reintento a fps=${retryFps}`,
    )
    const retry = await encodeOnce({ ...settings, fps: retryFps })
    if (webpFrameCount(retry) > 1) return retry
  }

  throw codedError(
    'WEBP_STATIC',
    'El video se codifico como una sola imagen; no se envia un sticker estatico',
  )
}

async function encodeVideoWebp(
  input,
  {
    duration,
    fps,
    quality,
    size,
    start = 0,
    compressionLevel = WEBP_COMPRESSION_LEVEL,
    timeout,
  },
) {
  const cache = encodeCache.getStore()
  const cacheKey = cache
    ? cacheKeyOf(input, { duration, fps, quality, size, start, compressionLevel })
    : null

  if (cacheKey && cache.has(cacheKey)) {
    return perfStage('webp.cache', () => cache.get(cacheKey), {
      hit: true,
      duration,
      fps,
      quality,
      size,
    })
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const tmp = fs.mkdtempSync(path.join(config.paths.temp, 'ss-webp-'))

  try {
    let inputPath = input
    if (typeof input !== 'string') {
      inputPath = path.join(tmp, 'input')
      fs.writeFileSync(inputPath, input)
    }

    const output = path.join(tmp, 'output.webp')
    // execFile exige un entero: la duracion del audio puede ser decimal (235.333...).
    // Un intento extra de busqueda puede pasar un timeout corto cuando ya hay
    // un candidato valido que conservar.
    const encodeTimeout = Math.ceil(timeout || Math.max(120000, duration * 4000))

    const encodeOnce = async (attempt) => {
      // hqdn3d limpia el grano de la fuente comprimida antes de escalar (ahorra
      // peso en WebP); lanczos conserva detalle y cas define bordes/rostros.
      const filter = `[0:v]fps=${attempt.fps},hqdn3d=1.5:1.5:6:6,scale=${attempt.size}:${attempt.size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${attempt.size}:${attempt.size},cas=0.45,format=rgba[out]`
      const seek = attempt.start > 0 ? ['-ss', String(attempt.start)] : []
      const args = (encoder) => [
        '-v', 'error', '-y',
        ...seek,
        '-t', String(attempt.duration),
        '-i', inputPath,
        '-filter_complex', filter,
        '-map', '[out]',
        '-an', '-sn', '-dn',
        '-c:v', encoder,
        '-threads', '2',
        '-quality', String(attempt.quality),
        '-compression_level', String(attempt.compressionLevel),
        '-loop', '0',
        '-f', 'webp',
        output,
      ]

      const meta = {
        outputPath: output,
        duration: attempt.duration,
        fps: attempt.fps,
        quality: attempt.quality,
        size: attempt.size,
        compressionLevel: attempt.compressionLevel,
        start: attempt.start,
      }

      try {
        await runFfmpeg(args(videoWebpEncoder), encodeTimeout, meta)
      } catch (error) {
        if (
          videoWebpEncoder === 'libwebp_anim' &&
          /unknown encoder 'libwebp_anim'/i.test(String(error.stderr || error.message))
        ) {
          videoWebpEncoder = 'libwebp'
          await runFfmpeg(args(videoWebpEncoder), encodeTimeout, meta)
        } else {
          throw error
        }
      }

      return perfStage('webp.read', () => fs.readFileSync(output))
    }

    const raw = await ensureAnimatedWebp(encodeOnce, {
      duration,
      fps,
      quality,
      size,
      start,
      compressionLevel,
    })
    const isAnimated = webpFrameCount(raw) > 1
    const sticker = await perfStage(
      'webp.exif',
      () =>
        new Exif({
          pack: config.pack,
          author: config.author,
          type: config.sticker.type,
        }).add(raw),
    )

    const result = { sticker, isAnimated, width: size, height: size }
    // Solo se cachean encodes con animacion real: un resultado de 1 fotograma
    // no debe reutilizarse como si fuera valido.
    if (cacheKey && isAnimated) cache.set(cacheKey, result)
    return result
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
        ? fillRemainingBudget(input, last, { start, budgetBytes, encode })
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
  const encode = options.encode || encodeVideoWebp
  const currentBytes = fit.webp.sticker.length

  // Early exit: con >=75% del presupuesto ya usado, otra pasada no aporta una
  // mejora perceptible y puede tardar minutos (method 6 en clips largos).
  if (currentBytes >= limit * FILL_EARLY_EXIT_RATIO) return fit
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
    webp = await encode(input, {
      duration,
      fps,
      start,
      size: fit.size,
      quality,
      compressionLevel,
      // Ya hay un candidato valido: si esta mejora se cuelga, se aborta y se
      // conserva el resultado anterior en vez de bloquear el sticker.
      timeout: SEARCH_ENCODE_TIMEOUT_MS,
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
export async function fitCeilingDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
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
export async function fitFullDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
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
export async function fitNormalDuration(input, duration, sourceFps = 0, start = 0, budgetBytes = MAX_STICKER_BYTES) {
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
export async function fitWebpWithFallback(input, sourceDuration, sourceFps = 0, options = {}) {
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
export async function fitWebp(input, maxDuration, sourceFps = 0, options = {}) {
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
