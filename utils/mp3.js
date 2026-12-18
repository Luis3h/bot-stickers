import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import config from '../config.js'

// Extraccion de la pista de audio de cualquier media (video, sticker, nota de
// voz) a un MP3 estandar que WhatsApp reproduce y deja descargar. El comando
// .mp3 comparte este modulo, igual que .audio delega en utils/audioEffects.js.

const SAMPLE_RATE = 44100
const OUTPUT_BITRATE = '192k'
const DEFAULT_NAME = 'audio-pixelbot'
const MAX_NAME_CHARS = 60
const FFMPEG_TIMEOUT_MS = 120000
const PROBE_TIMEOUT_MS = 30000

// Errores con los que FFmpeg/ffprobe avisan que el archivo no trae ninguna
// pista de audio (sticker WebP estatico, video mudo, GIF sin sonido...).
const NO_AUDIO_PATTERNS = [
  /does not contain any stream/i,
  /matches no streams/i,
  /no audio stream/i,
  /could not find (?:an )?audio stream/i,
  /audio: no such stream/i,
  /stream .*audio.*not found/i,
]

function codedError(code, message, extra = {}) {
  const error = new Error(message)
  error.code = code
  Object.assign(error, extra)
  return error
}

export function missingAudioStream(text) {
  const value = String(text || '')
  if (!value.trim()) return false
  return NO_AUDIO_PATTERNS.some((pattern) => pattern.test(value))
}

// Nombre descargable para el MP3: "mi rola" -> "mi_rola.mp3". Quita tildes,
// separa con guiones bajos y corta los caracteres que Windows no acepta.
export function audioFileName(raw) {
  const base = String(raw ?? '')
    .replace(/\.mp3\s*$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_NAME_CHARS)
    .replace(/_+$/g, '')

  return `${base || DEFAULT_NAME}.mp3`
}

// Exportada para poder probar el corte por timeout cuando el proceso se cuelga.
export function runProcess(command, args, timeout = FFMPEG_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child

    try {
      child = spawn(command, args, { windowsHide: true })
    } catch (error) {
      reject(codedError('SPAWN_FAILED', `No pude ejecutar ${command}: ${error.message}`))
      return
    }

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      reject(codedError('TIMEOUT', 'La conversion de audio tardo demasiado'))
    }, timeout)
    if (typeof timer.unref === 'function') timer.unref()

    child.stdout?.on('data', (chunk) => {
      stdout += chunk
    })

    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 8000) stderr += chunk
    })

    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve({ stdout, stderr })
    }

    child.on('error', (error) => {
      finish(codedError('SPAWN_FAILED', `No pude ejecutar ${command}: ${error.message}`))
    })

    child.on('close', (code) => {
      if (code === 0) {
        finish(null)
        return
      }

      const detail = String(stderr).trim().split(/\r?\n/).filter(Boolean).pop() || ''
      finish(codedError('FFMPEG_FAILED', detail || `${command} salio con codigo ${code}`, { stderr }))
    })
  })
}

// ffprobe responde rapido si el archivo trae al menos una pista de audio.
// Devuelve null cuando no se puede saber (ffprobe ausente o archivo ilegible):
// en ese caso FFmpeg da el error real y se clasifica igual.
async function probeHasAudio(filePath) {
  try {
    const { stdout } = await runProcess(
      config.ffprobePath || 'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'csv=p=0',
        filePath,
      ],
      PROBE_TIMEOUT_MS,
    )
    return String(stdout).trim().length > 0
  } catch {
    return null
  }
}

async function probeSeconds(filePath) {
  try {
    const { stdout } = await runProcess(
      config.ffprobePath || 'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
      PROBE_TIMEOUT_MS,
    )
    const seconds = Number(String(stdout).trim())
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  } catch {
    return 0
  }
}

// Extrae la pista de audio y la deja en outputPath como MP3 44.1 kHz / 192 kbps.
// Lanza NO_AUDIO cuando el archivo no tiene sonido (sticker estatico, video mudo).
export async function extractAudioTrack(inputPath, outputPath) {
  if (!inputPath || !outputPath) {
    throw codedError('BAD_PATHS', 'Faltan las rutas de entrada o salida del audio')
  }

  const hasAudio = await probeHasAudio(inputPath)
  if (hasAudio === false) {
    throw codedError('NO_AUDIO', 'El archivo no tiene pista de audio')
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true })

  try {
    await runProcess(config.ffmpegPath || 'ffmpeg', [
      '-v', 'error',
      '-y',
      '-i', inputPath,
      '-vn', '-sn', '-dn',
      '-c:a', 'libmp3lame',
      '-b:a', OUTPUT_BITRATE,
      '-ar', String(SAMPLE_RATE),
      '-f', 'mp3',
      outputPath,
    ])
  } catch (error) {
    if (error.code === 'FFMPEG_FAILED' && missingAudioStream(`${error.stderr || ''}\n${error.message}`)) {
      throw codedError('NO_AUDIO', 'El archivo no tiene pista de audio', { cause: error })
    }
    throw error
  }

  let stat
  try {
    stat = fs.statSync(outputPath)
  } catch {
    throw codedError('EMPTY_OUTPUT', 'El audio extraido quedo vacio')
  }

  if (!stat.size) {
    throw codedError('EMPTY_OUTPUT', 'El audio extraido quedo vacio')
  }

  return {
    outputPath,
    bytes: stat.size,
    seconds: await probeSeconds(outputPath),
  }
}
