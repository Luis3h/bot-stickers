import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { setFfmpegPath, Sticker } from 'wa-sticker-formatter'
import config from '../../config.js'
import { perfStage, perfTool } from '../perf.js'
import { removeTempDir } from '../temp.js'
import {
  AUDIO_BITRATES,
  AUDIO_BUDGET_BYTES,
  AUDIO_SAMPLE_RATES,
  MAX_AUDIO_BYTES,
  MAX_STATIC_SOUND_SECONDS,
  MAX_STICKER_BYTES,
  STATIC_AUDIO_MIN_KBPS,
  STATIC_FRAME_QUALITY,
  STATIC_FRAME_SIZE,
  VIDEO_BUDGET_MARGIN,
} from './constants.js'

const execFileAsync = promisify(execFile)

if (config.ffmpegPath) {
  setFfmpegPath(config.ffmpegPath)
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

export function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

// Cuenta los fotogramas de un WebP animado leyendo los chunks ANMF del RIFF.
// Un WebP estatico (VP8/VP8L) devuelve 0. Sirve para no enviar en silencio un
// sticker de una sola imagen cuando el video si tenia movimiento.
export function webpFrameCount(buffer) {
  if (!buffer || buffer.length < 12) return 0
  if (buffer.toString('ascii', 0, 4) !== 'RIFF') return 0
  if (buffer.toString('ascii', 8, 12) !== 'WEBP') return 0

  let frames = 0
  let offset = 12

  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    if (id === 'ANMF') frames += 1
    offset += 8 + size + (size % 2)
  }

  return frames
}
// La salida de ffmpeg suele ser el ultimo argumento; si no se indica, se usa
// para registrar el peso del archivo generado.
function inferOutputPath(args) {
  const last = args[args.length - 1]
  if (!last || String(last).startsWith('-') || String(last).startsWith('pipe:')) return undefined
  return last
}

export async function runFfmpeg(args, timeout = 120000, meta = {}) {
  return perfTool(
    'ffmpeg',
    args,
    { ...meta, outputPath: meta.outputPath || inferOutputPath(args) },
    () =>
      execFileAsync(config.ffmpegPath, args, {
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      }),
  )
}

async function runFfprobe(args, timeout = 30000) {
  return perfTool('ffprobe', args, {}, () =>
    execFileAsync(config.ffprobePath, args, {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    }),
  )
}

function fpsFromRate(rate) {
  const [num, den] = String(rate || '').split('/').map(Number)
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 0
  return num / den
}

export async function probe(filePath, run = runFfprobe) {
  const { stdout } = await run([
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
export async function buildWebp(input, duration, fps, quality, maxSize = 0) {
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
export async function extractFrame(inputPath, start, dir, size = STATIC_FRAME_SIZE) {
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
// Argumentos del audio del sound sticker. El recorte se hace tambien en el
// filtro (atrim + asetpts + aresample) y no solo con -ss/-t: asi el audio
// siempre empieza en 0 y dura exactamente lo pedido, aunque el contenedor de
// origen tenga un inicio distinto o el rango caiga a mitad de un paquete.
export function audioEncodeArgs({
  inputPath,
  outputPath,
  duration,
  bitrate,
  start = 0,
  sampleRate = 24000,
}) {
  const seconds = Math.max(0.1, Math.round((Number(duration) || 0) * 1000) / 1000)
  const seek = Number(start) > 0 ? ['-ss', String(start)] : []
  const filter = [
    'asetpts=PTS-STARTPTS',
    'aresample=async=1:first_pts=0',
    // Si la fuente se acaba antes que el rango, se rellena con silencio: el
    // audio del sticker debe durar lo mismo que el video.
    'apad',
    `atrim=duration=${seconds}`,
  ].join(',')

  return [
    '-v', 'error', '-y',
    ...seek,
    '-i', inputPath,
    '-map', '0:a:0',
    '-vn', '-sn', '-dn',
    '-af', filter,
    '-c:a', 'libopus',
    '-b:a', `${bitrate}k`,
    '-vbr', 'constrained',
    '-ar', String(sampleRate),
    '-ac', '1',
    '-t', String(seconds),
    '-f', 'ogg',
    outputPath,
  ]
}

export async function encodeAudio(
  inputPath,
  duration,
  dir,
  bitrates = AUDIO_BITRATES,
  start = 0,
  maxBytes = MAX_AUDIO_BYTES,
) {
  let lastSize = 0
  let attempt = 0
  const codec = 'libopus'
  const sampleRate = AUDIO_SAMPLE_RATES[codec] || 24000

  for (const bitrate of bitrates) {
    attempt += 1
    const outputPath = path.join(dir, `audio-${bitrate}.ogg`)

    await runFfmpeg(
      audioEncodeArgs({ inputPath, outputPath, duration, bitrate, start, sampleRate }),
      Math.ceil(Math.max(120000, duration * 4000)),
      {
        attempt,
        outputPath,
        bitrate,
        duration,
      },
    )

    lastSize = await perfStage('audio.stat', () => fs.statSync(outputPath).size)

    if (lastSize <= maxBytes) {
      const seconds = await perfStage('audio.probe', () => probeDuration(outputPath))

      return {
        buffer: await perfStage('audio.read', () => fs.readFileSync(outputPath)),
        seconds: Math.max(1, Math.round(seconds)),
        duration: seconds,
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

// Bitrate segun la duracion: 32k en clips cortos y 24k en los largos. En mono y
// en el altavoz del celular no hay diferencia audible, y el video recupera el
// peso que antes se iba en audio (~50%). El presupuesto manda si es mas bajo.
// <=15 s: 32k | 16-30 s: 28k | >30 s: 24k.
// `minKbps` sube el piso para el audio de un video casi estatico (nunca < 20k).
function audioBitrateFor(duration, budgetBytes = AUDIO_BUDGET_BYTES, minKbps = 12) {
  const seconds = Math.max(1, duration)
  const budgetKbps = Math.floor((budgetBytes * 8) / 1000 / seconds)
  let kbps

  if (seconds <= 15) {
    kbps = 32
  } else if (seconds <= 30) {
    kbps = 28
  } else {
    kbps = 24
  }

  return Math.max(minKbps, Math.min(kbps, budgetKbps))
}

export function audioBitrateAttempts(duration, budgetBytes = AUDIO_BUDGET_BYTES, minKbps = 12) {
  const start = audioBitrateFor(duration, budgetBytes, minKbps)
  return [start, ...AUDIO_BITRATES.filter((kbps) => kbps < start && kbps >= minKbps)]
}

// El video solo puede gastar lo que deja el audio ya codificado (menos margen).
export function videoBudgetFor(audioBytes = 0) {
  const audio = Math.max(0, audioBytes)
  const margin = audio > 0 ? VIDEO_BUDGET_MARGIN : 0
  return Math.max(1, MAX_STICKER_BYTES - audio - margin)
}
