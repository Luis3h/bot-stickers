import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { perfStage, perfTool } from './perf.js'

const execFileAsync = promisify(execFile)

// Muchos videos musicales (sobre todo de TikTok/YouTube) repiten el mismo
// fragmento de video mientras el audio sigue. Codificar el video completo gasta
// peso y calidad de sobra: al sticker le basta con un ciclo, porque WhatsApp lo
// repite solo. El audio si se codifica completo.
//
// La deteccion se hace sobre fotogramas pequenos en escala de grises: primero
// se compara un hash de 256 bits (rapido) y solo si el tramo final parece
// periodico se confirma pixel a pixel (para no recortar por casualidad).

const FRAME_SIZE = 48
const HASH_BLOCKS = 16 // 16x16 bloques -> hash de 256 bits
const HASH_WORDS = 8
const HASH_TOLERANCE = 20 // bits distintos permitidos en el prefiltro
const PIXEL_TOLERANCE = 20 // diferencia maxima por pixel (0-255)
const MAX_CHANGED_RATIO = 0.005 // porcentaje de pixeles que pueden cambiar
const MAX_MEAN_DIFF = 0.8
// Un video practicamente congelado no gana nada al recortarse: si no hay
// movimiento, no se toca (evita congelar un video con cambios muy sutiles).
const MOTION_MIN_MEAN = 0.9
// Un movimiento lento casi no cambia entre fotogramas seguidos, pero si se
// acumula respecto al primero. En la rejilla 16x16 el ruido de compresion se
// promedia y el contenido que se mueve sigue notandose.
const STATIC_DRIFT_TOLERANCE = 12
const STATIC_MAX_DRIFT_MEAN = 0.75
const STATIC_MAX_DRIFT_RATIO = 0.01
const MIN_PERIOD_SECONDS = 0.4
const MIN_SAVED_SECONDS = 0.8
const MIN_SAVED_RATIO = 0.15
const MIN_ANALYZE_SECONDS = 1.5
// Mas alla de 20 min el audio ya no cabe en el limite de WhatsApp y el analisis
// costaria mas de lo que ahorra.
const MAX_ANALYZE_SECONDS = 1200
const MAX_ANALYZE_FRAMES = 2400
const MAX_EXTRACT_BYTES = 32 * 1024 * 1024

// Sub-bucle: aunque el video entero no sea periodico (boca/lip-sync o texto
// cambian en cada repeticion), el personaje suele reciclar el mismo ciclo de
// animacion. Se compara en 16x16 gris para mirar solo la pose del cuerpo,
// ignorando cambios pequenos de boca o subtitulos.
const SUB_SIZE = 16
const SUB_PIXEL_TOLERANCE = 24 // diferencia por pixel que se considera "igual"
const SUB_MIN_SIMILARITY = 0.85 // similitud estructural media del tramo
const SUB_FRAME_MIN_SIMILARITY = 0.8 // similitud minima por fotograma
const SUB_MIN_MATCH_RATIO = 0.9 // fotogramas que deben superar el minimo
const SUB_MAX_MEAN_DIFF = 24
const SUB_MIN_SECONDS = 3
const SUB_MAX_SECONDS = 8
const SUB_MAX_OFFSET = 2 // tolerancia de ±2 fotogramas para periodos que varian
const SUB_MOTION_MIN_MEAN = 0.35 // sin movimiento de pose no hay bucle que valga
const SUB_MOTION_MIN_ACTIVE = 0.15 // fraccion de la rejilla que debe moverse
const SUB_START_SECONDS = [0, 5, 6, 7, 8] // t=0 y saltando una posible intro

function popcount(value) {
  let x = value >>> 0
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  x = (x + (x >>> 4)) & 0x0f0f0f0f
  return (x * 0x01010101) >>> 24
}

function hashDistance(a, b) {
  let distance = 0
  for (let i = 0; i < HASH_WORDS; i += 1) distance += popcount(a[i] ^ b[i])
  return distance
}

// Hash perceptual: promedio de 16x16 bloques y un bit por bloque segun si esta
// por encima de la media de la imagen. Aguanta ruido de compresion y cambios leves.
export function buildFrameHash(frame, size = FRAME_SIZE) {
  const blocks = HASH_BLOCKS
  const blockSize = size / blocks
  const values = new Float32Array(blocks * blocks)
  let total = 0

  for (let by = 0; by < blocks; by += 1) {
    for (let bx = 0; bx < blocks; bx += 1) {
      let sum = 0
      for (let y = 0; y < blockSize; y += 1) {
        const row = (by * blockSize + y) * size + bx * blockSize
        for (let x = 0; x < blockSize; x += 1) sum += frame[row + x]
      }
      const average = sum / (blockSize * blockSize)
      values[by * blocks + bx] = average
      total += average
    }
  }

  const mean = total / values.length
  const hash = new Uint32Array(HASH_WORDS)
  for (let index = 0; index < values.length; index += 1) {
    if (values[index] >= mean) hash[index >> 5] |= 1 << (index & 31)
  }
  return hash
}

function pixelDiff(a, b, tolerance) {
  let changed = 0
  let total = 0
  const length = Math.min(a.length, b.length)

  for (let i = 0; i < length; i += 1) {
    const diff = Math.abs(a[i] - b[i])
    total += diff
    if (diff > tolerance) changed += 1
  }

  return {
    mean: length > 0 ? total / length : 0,
    changedRatio: length > 0 ? changed / length : 1,
  }
}

function framesMatch(a, b, tolerance) {
  const diff = pixelDiff(a, b, tolerance)
  return diff.changedRatio <= MAX_CHANGED_RATIO && diff.mean <= MAX_MEAN_DIFF
}

// Suma acumulada del movimiento entre fotogramas consecutivos. Permite saber en
// O(1) si un tramo concreto (no solo el video entero) tiene movimiento real.
function motionPrefix(frames) {
  const prefix = new Float64Array(frames.length)

  for (let i = 1; i < frames.length; i += 1) {
    prefix[i] = prefix[i - 1] + pixelDiff(frames[i - 1], frames[i], PIXEL_TOLERANCE).mean
  }

  return prefix
}

function motionAverage(prefix, from = 0) {
  const count = prefix.length - 1 - from
  if (count <= 0) return 0
  return (prefix[prefix.length - 1] - prefix[from]) / count
}

// Un video practicamente congelado no gana nada al recortarse, pero el llamador
// si necesita distinguirlo de "no se encontro bucle": se puede mandar como foto.
// No basta con que el promedio entre fotogramas seguidos sea bajo: un objeto que
// se desplaza lento tambien cumple eso y antes terminaba como sticker estatico
// (con audio). Se exige ademas que nada se haya alejado del primer fotograma.
export function isAlmostStatic(frames, fps) {
  if (!Array.isArray(frames) || frames.length < 2 || !(fps > 0)) return false
  if (motionAverage(motionPrefix(frames)) >= MOTION_MIN_MEAN) return false

  const small = frames.map((frame) => downsampleFrame(frame, FRAME_SIZE))
  const first = small[0]

  for (let i = 1; i < small.length; i += 1) {
    let sum = 0
    let changed = 0

    for (let k = 0; k < first.length; k += 1) {
      const diff = Math.abs(small[i][k] - first[k])
      sum += diff
      if (diff > STATIC_DRIFT_TOLERANCE) changed += 1
    }

    if (sum / first.length > STATIC_MAX_DRIFT_MEAN) return false
    if (changed / first.length > STATIC_MAX_DRIFT_RATIO) return false
  }

  return true
}

// Devuelve el tramo repetido mas corto que explique el final del video.
// `frames` son fotogramas en gris (FRAME_SIZE x FRAME_SIZE).
// El resultado usa segundos relativos al inicio del fragmento analizado:
//   videoDuration = intro + un ciclo (lo unico que hay que codificar)
//   loopSeconds   = longitud de un ciclo
//   savedSeconds  = video que se deja fuera
export function findLoop(frames, fps, size = FRAME_SIZE) {
  if (!Array.isArray(frames) || frames.length < 8) return null
  if (!(fps > 0)) return null

  const total = frames.length
  const analysisSeconds = total / fps
  if (analysisSeconds < MIN_ANALYZE_SECONDS) return null

  const motion = motionPrefix(frames)

  if (motionAverage(motion) < MOTION_MIN_MEAN) {
    console.log('[SS] video casi estatico: no busco bucle')
    return null
  }

  const hashes = frames.map((frame) => buildFrameHash(frame, size))
  const minPeriod = Math.max(2, Math.round(fps * MIN_PERIOD_SECONDS))
  const maxPeriod = Math.floor(total / 2)
  const minSavedFrames = Math.max(
    Math.round(fps * MIN_SAVED_SECONDS),
    Math.ceil(total * MIN_SAVED_RATIO),
  )

  for (let period = minPeriod; period <= maxPeriod; period += 1) {
    // Condicion rapida: el ultimo fotograma debe parecerse al de un ciclo antes.
    if (hashDistance(hashes[total - 1], hashes[total - 1 - period]) > HASH_TOLERANCE) {
      continue
    }

    // Se recorre hacia atras el tramo final que se repite cada `period` frames.
    // Se corta en el primer par de fallos seguidos: mas alla empieza la parte
    // que no es bucle (por ejemplo, una intro).
    const end = total - period
    let start = end
    let consecutive = 0

    for (let i = end - 1; i >= 0; i -= 1) {
      const ok = hashDistance(hashes[i], hashes[i + period]) <= HASH_TOLERANCE

      if (ok) {
        start = i
        consecutive = 0
        continue
      }

      consecutive += 1
      if (consecutive >= 2) break
      start = i
    }

    // Un fallo suelto al inicio del tramo es ruido, no parte del bucle.
    while (
      start < end &&
      hashDistance(hashes[start], hashes[start + period]) > HASH_TOLERANCE
    ) {
      start += 1
    }

    const compared = end - start

    // Se necesitan al menos dos ciclos completos y un ahorro que valga la pena.
    if (compared < period || compared < minSavedFrames) continue

    // El tramo repetido tiene que moverse: un cierre en negro o un frame
    // congelado al final no es un bucle y no se debe recortar.
    if (motionAverage(motion, start) < MOTION_MIN_MEAN) continue

    // El empalme (ultimo frame conservado -> primer frame del ciclo) tiene que
    // ser exacto; si no, el bucle parpadearia en WhatsApp.
    if (!framesMatch(frames[start], frames[start + period], PIXEL_TOLERANCE)) continue

    let pixelMismatches = 0
    for (let i = start; i < total - period; i += 1) {
      if (!framesMatch(frames[i], frames[i + period], PIXEL_TOLERANCE)) pixelMismatches += 1
    }

    const maxPixelMismatches = Math.max(1, Math.floor(compared * 0.01))
    if (pixelMismatches > maxPixelMismatches) continue

    const loopSeconds = period / fps
    const videoSeconds = (start + period) / fps
    const savedSeconds = compared / fps

    if (videoSeconds >= analysisSeconds - 0.1) continue

    return {
      introSeconds: start / fps,
      loopSeconds,
      videoSeconds,
      savedSeconds,
      cycles: (total - start) / period,
      analysisSeconds,
    }
  }

  return null
}

// Reduce un fotograma a 16x16 promediando bloques: los cambios de boca o de
// texto pesan muy poco y la pose del cuerpo domina la comparacion.
function downsampleFrame(frame, size, target = SUB_SIZE) {
  if (size === target) return frame

  const out = new Uint8Array(target * target)
  for (let ty = 0; ty < target; ty += 1) {
    const y0 = Math.floor((ty * size) / target)
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * size) / target))

    for (let tx = 0; tx < target; tx += 1) {
      const x0 = Math.floor((tx * size) / target)
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * size) / target))
      let sum = 0
      let count = 0

      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          sum += frame[y * size + x]
          count += 1
        }
      }

      out[ty * target + tx] = Math.round(sum / count)
    }
  }

  return out
}

// Similitud estructural: porcentaje de pixeles que no cambian mas que la
// tolerancia (aguanta ruido de compresion) y diferencia media como control.
function structureSimilarity(a, b) {
  let close = 0
  let total = 0

  for (let i = 0; i < a.length; i += 1) {
    const diff = Math.abs(a[i] - b[i])
    total += diff
    if (diff <= SUB_PIXEL_TOLERANCE) close += 1
  }

  return { ratio: close / a.length, mean: total / a.length }
}

// Movimiento real de la pose dentro de una ventana: cuantos bloques de la
// rejilla 16x16 cambian y cuanto. Una boca o un texto que cambian no deben
// contar como un bucle de animacion si el cuerpo esta quieto.
function poseMotion(small, from, to) {
  if (to - from < 1) return { activeRatio: 0, meanDiff: 0 }

  const length = small[from].length
  const min = new Uint8Array(length).fill(255)
  const max = new Uint8Array(length)
  let diffSum = 0

  for (let i = from; i <= to; i += 1) {
    const frame = small[i]
    for (let k = 0; k < length; k += 1) {
      if (frame[k] < min[k]) min[k] = frame[k]
      if (frame[k] > max[k]) max[k] = frame[k]
    }

    if (i > from) {
      let diff = 0
      for (let k = 0; k < length; k += 1) diff += Math.abs(frame[k] - small[i - 1][k])
      diffSum += diff / length
    }
  }

  let active = 0
  for (let k = 0; k < length; k += 1) {
    if (max[k] - min[k] > 8) active += 1
  }

  return { activeRatio: active / length, meanDiff: diffSum / (to - from) }
}

function hasPoseMotion(small, from, to) {
  const motion = poseMotion(small, from, to)
  return motion.meanDiff >= SUB_MOTION_MIN_MEAN && motion.activeRatio >= SUB_MOTION_MIN_ACTIVE
}

// Compara el tramo [start, start+period) con el siguiente, y si hay mas video
// con el posterior, permitiendo un desfase de ±SUB_MAX_OFFSET por fotograma
// (el periodo puede variar uno o dos frames entre repeticiones).
function periodSupport(small, start, period, offsets) {
  const total = small.length
  const limit = Math.min(total - period, start + period * 3)
  if (limit <= start) return null

  let compared = 0
  let matched = 0
  let ratioSum = 0
  let meanSum = 0

  for (let i = start; i < limit; i += 1) {
    let best = null
    for (const offset of offsets) {
      const j = i + period + offset
      if (j < 0 || j >= total) continue
      const cmp = structureSimilarity(small[i], small[j])
      if (!best || cmp.ratio > best.ratio) best = cmp
    }
    if (!best) continue

    compared += 1
    ratioSum += best.ratio
    meanSum += best.mean
    if (best.ratio >= SUB_FRAME_MIN_SIMILARITY) matched += 1

    // Descarte temprano: si ya va mal, no vale la pena seguir comparando.
    if (compared >= 12 && matched / compared < 0.5) return null
  }

  // Al menos un ciclo completo de comparaciones.
  if (compared < period) return null

  return {
    ratio: ratioSum / compared,
    mean: meanSum / compared,
    matchRatio: matched / compared,
    compared,
  }
}

// Ajusta el final del sub-clip (±2 frames) solo si el empalme por defecto no
// conecta bien: el ultimo fotograma debe enlazar suave con el primero.
function seamScore(small, start, end) {
  if (end <= start + 2 || end > small.length) return null

  if (end < small.length) {
    // El sucesor natural del ultimo frame es `end`; al reiniciar se ve `start`.
    return structureSimilarity(small[end], small[start]).ratio
  }

  if (start > 0) return structureSimilarity(small[end - 1], small[start - 1]).ratio
  return structureSimilarity(small[end - 1], small[start]).ratio
}

function adjustSeam(small, start, period) {
  const base = start + period
  const baseScore = seamScore(small, start, base)
  if (baseScore == null || baseScore >= 0.75) return base

  let best = { end: base, score: baseScore }

  for (let delta = -SUB_MAX_OFFSET; delta <= SUB_MAX_OFFSET; delta += 1) {
    if (delta === 0) continue
    const end = base + delta
    const score = seamScore(small, start, end)
    if (score == null) continue
    if (score > best.score + 1e-9) best = { end, score }
  }

  return best.end
}

// Con tolerancia ±2 una ventana puede encajar desplazada (p. ej. p=47 encaja
// con +2 en un ciclo real de 50). Se repasa el rango con alineacion exacta y se
// conserva el periodo que mejor explica la repeticion, prefiriendo el cercano
// al detectado cuando hay empate.
function refinePeriod(small, start, period, minPeriod, maxPeriod) {
  let best = null

  for (let candidate = minPeriod; candidate <= maxPeriod; candidate += 1) {
    if (start + candidate * 2 > small.length) continue

    const support = periodSupport(small, start, candidate, [0])
    if (!support) continue

    const score =
      support.ratio - support.mean * 0.002 - Math.abs(candidate - period) * 0.0001
    if (!best || score > best.score + 1e-9) best = { period: candidate, score }
  }

  return best ? best.period : period
}

// Busca un sub-clip de 3 a 8 s que se repita en cualquier punto posterior con
// >=85% de similitud estructural. Devuelve el tramo a conservar (solo ese
// ciclo) o null. `videoStart` es relativo al inicio del fragmento analizado.
export function findSubLoop(frames, fps, size = FRAME_SIZE) {
  if (!Array.isArray(frames) || frames.length < 8) return null
  if (!(fps > 0)) return null

  const total = frames.length
  const analysisSeconds = total / fps
  if (analysisSeconds < SUB_MIN_SECONDS * 2) return null

  const motion = motionPrefix(frames)
  if (motionAverage(motion) < MOTION_MIN_MEAN) {
    console.log('[SS] video casi estatico: no busco sub-bucle')
    return null
  }

  const small = frames.map((frame) => downsampleFrame(frame, size))
  const offsets = []
  for (let offset = -SUB_MAX_OFFSET; offset <= SUB_MAX_OFFSET; offset += 1) {
    offsets.push(offset)
  }

  const minPeriod = Math.max(3, Math.round(fps * SUB_MIN_SECONDS))
  const maxPeriod = Math.min(
    Math.round(fps * SUB_MAX_SECONDS),
    Math.floor((total - 1) / 2),
  )
  if (maxPeriod < minPeriod) return null

  const starts = []
  for (const seconds of SUB_START_SECONDS) {
    const index = Math.round(seconds * fps)
    if (index + minPeriod * 2 > total) continue
    if (!starts.includes(index)) starts.push(index)
  }

  let best = null

  for (const start of starts) {
    for (let period = minPeriod; period <= maxPeriod; period += 1) {
      if (start + period * 2 > total) break
      // Un tramo sin movimiento de pose (solo boca/texto) no es un bucle util.
      if (!hasPoseMotion(small, start, start + period)) continue

      const support = periodSupport(small, start, period, offsets)
      if (!support) continue
      if (support.ratio < SUB_MIN_SIMILARITY) continue
      if (support.matchRatio < SUB_MIN_MATCH_RATIO) continue
      if (support.mean > SUB_MAX_MEAN_DIFF) continue

      // Los periodos se prueban de menor a mayor: se conserva el ciclo mas
      // corto salvo que uno mas largo explique claramente mejor la repeticion.
      if (!best || support.ratio > best.score + 0.01) {
        best = { start, period, score: support.ratio }
      }
    }
  }

  if (!best) return null

  const refined = refinePeriod(small, best.start, best.period, minPeriod, maxPeriod)
  const end = adjustSeam(small, best.start, refined)
  if (!end) return null

  const period = end - best.start
  if (period < minPeriod) return null

  const loopSeconds = period / fps

  return {
    subclip: true,
    introSeconds: best.start / fps,
    videoStart: best.start / fps,
    loopSeconds,
    videoSeconds: loopSeconds,
    savedSeconds: (total - period) / fps,
    cycles: (total - best.start) / period,
    analysisSeconds,
  }
}

function sampleFpsFor(duration) {
  const ideal = Math.min(12, Math.max(2, MAX_ANALYZE_FRAMES / Math.max(1, duration)))
  return Math.max(2, Math.floor(ideal))
}

async function extractFrames(inputPath, { start = 0, duration = 0, fps }) {
  const seek = start > 0 ? ['-ss', String(start)] : []
  const limit = duration > 0 ? ['-t', String(duration)] : []
  const filter = `fps=${fps},scale=${FRAME_SIZE}:${FRAME_SIZE}:flags=area,format=gray`

  const args = [
    '-v', 'error',
    ...seek,
    ...limit,
    '-i', inputPath,
    '-an', '-sn', '-dn',
    '-vf', filter,
    '-f', 'rawvideo',
    '-pix_fmt', 'gray',
    'pipe:1',
  ]

  const { stdout } = await perfTool('ffmpeg', args, { purpose: 'loop-frames' }, () =>
    execFileAsync(
      config.ffmpegPath,
      args,
      {
        encoding: 'buffer',
        maxBuffer: MAX_EXTRACT_BYTES,
        timeout: Math.ceil(Math.min(180000, Math.max(30000, duration * 1000))),
        windowsHide: true,
      },
    ),
  )

  const frameBytes = FRAME_SIZE * FRAME_SIZE
  const frames = []
  for (let offset = 0; offset + frameBytes <= stdout.length; offset += frameBytes) {
    frames.push(stdout.subarray(offset, offset + frameBytes))
  }
  return frames
}

// Analiza el video y devuelve el bucle detectado (o null). Cualquier error se
// propaga para que el llamador decida: el recorte de bucle siempre es opcional.
export async function analyzeVideoLoop(inputPath, { start = 0, duration = 0, searchLoop = true } = {}) {
  if (!(duration >= MIN_ANALYZE_SECONDS)) return null
  if (duration > MAX_ANALYZE_SECONDS) return null

  const fps = sampleFpsFor(duration)
  const frames = await perfStage(
    'loop.extract',
    () => extractFrames(inputPath, { start, duration, fps }),
    { fps, seconds: duration },
  )
  if (frames.length < 8) return null

  // Un video casi estatico no tiene bucle que buscar, pero se avisa para que el
  // llamador lo trate como foto + audio (un solo fotograma) en vez de video.
  if (await perfStage('loop.static', () => isAlmostStatic(frames, fps))) {
    console.log('[SS] video casi estatico: no busco bucle')
    return { almostStatic: true }
  }

  // El llamador puede pedir solo la deteccion de "casi estatico" (por ejemplo,
  // en un rango explicito donde no conviene acortar el video al sub-ciclo).
  if (!searchLoop) return null

  // Primero el bucle global (video entero periodico). Si falla, se buscan
  // sub-clips repetidos: el cuerpo puede reciclar su ciclo aunque la boca o el
  // texto cambien en cada repeticion.
  let loop = await perfStage('loop.find', () => findLoop(frames, fps))
  if (!loop) {
    loop = await perfStage('loop.findSub', () => findSubLoop(frames, fps))
    if (loop) {
      console.log(
        `[SS] sub-bucle detectado: desde ${loop.videoStart.toFixed(2)}s, ciclo ${loop.loopSeconds.toFixed(2)}s`,
      )
    }
  }
  if (!loop) return null

  // No se aceptan recortes que ahorren menos de lo minimo configurado.
  if (loop.savedSeconds < MIN_SAVED_SECONDS) return null

  return {
    ...loop,
    fps,
    videoStart: loop.videoStart || 0,
    // En el bucle global el video conserva la intro y un ciclo; en un sub-clip
    // se conserva solo el ciclo repetido (el audio va completo aparte).
    videoDuration: Math.min(duration, Math.max(1, loop.videoSeconds)),
  }
}
