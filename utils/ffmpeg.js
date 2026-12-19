import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import sharp from 'sharp'
import config from '../config.js'
import { removeTempDir } from './temp.js'

const SIZE = 512
const FPS = 30
const AUDIO_BITRATE = '128k'
const FFMPEG_THREADS = '2'

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

// execFile ya es asíncrono, pero además bajamos la prioridad del proceso hijo:
// así ffmpeg no le quita CPU al keep alive de Baileys en equipos modestos.
function runLowPriority(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, options, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })

    child.once('spawn', () => {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // Si el sistema no permite cambiar la prioridad, seguimos igual.
      }
    })
  })
}

async function runFfmpeg(args, timeout = 120000) {
  return runLowPriority(config.ffmpegPath, args, {
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  })
}

async function runFfprobe(args, timeout = 30000) {
  return runLowPriority(config.ffprobePath, args, {
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  })
}

async function probeAudio(filePath) {
  const { stdout } = await runFfprobe([
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type',
    '-of',
    'json',
    filePath,
  ])

  const info = JSON.parse(stdout)
  const streams = Array.isArray(info.streams) ? info.streams : []

  return {
    duration: Number(info.format?.duration || 0),
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  }
}

export async function extractFirstFrame(video) {
  if (!video || video.length === 0) {
    throw codedError('EMPTY_VIDEO', 'El video esta vacio')
  }

  await fs.promises.mkdir(config.paths.temp, { recursive: true })
  const dir = await fs.promises.mkdtemp(path.join(config.paths.temp, 'frame-'))

  try {
    const inputPath = path.join(dir, 'input')
    const outputPath = path.join(dir, 'frame.png')

    await fs.promises.writeFile(inputPath, video)

    await runFfmpeg([
      '-v',
      'error',
      '-y',
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-f',
      'image2',
      outputPath,
    ])

    const buffer = await fs.promises.readFile(outputPath)
    if (buffer.length === 0) {
      throw codedError('NO_FRAME', 'No pude extraer un fotograma del video')
    }

    return buffer
  } finally {
    removeTempDir(dir)
  }
}

// Separada del render para poder probar los límites de CPU sin ejecutar ffmpeg.
export function photoAudioArgs({ imagePath, audioPath, outputPath }) {
  const filter = `scale=${SIZE}:${SIZE}:force_original_aspect_ratio=increase,crop=${SIZE}:${SIZE}`

  return [
    '-v',
    'error',
    '-y',
    '-loop',
    '1',
    '-framerate',
    String(FPS),
    '-i',
    imagePath,
    '-i',
    audioPath,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    filter,
    '-c:v',
    'libx264',
    '-threads',
    FFMPEG_THREADS,
    '-filter_threads',
    FFMPEG_THREADS,
    '-preset',
    'ultrafast',
    '-tune',
    'stillimage',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(FPS),
    '-c:a',
    'aac',
    '-b:a',
    AUDIO_BITRATE,
    '-shortest',
    '-movflags',
    '+faststart',
    outputPath,
  ]
}

export async function buildPhotoAudioVideo(image, audio) {
  if (!image || image.length === 0) {
    throw codedError('EMPTY_IMAGE', 'La foto esta vacia')
  }

  if (!audio || audio.length === 0) {
    throw codedError('EMPTY_AUDIO', 'El audio esta vacio')
  }

  await fs.promises.mkdir(config.paths.temp, { recursive: true })
  const dir = await fs.promises.mkdtemp(path.join(config.paths.temp, 'fotoaudio-'))

  try {
    const imagePath = path.join(dir, 'photo.png')
    const audioPath = path.join(dir, 'audio')
    const outputPath = path.join(dir, 'video.mp4')

    const normalized = await sharp(image, { failOn: 'none' }).rotate().png().toBuffer()
    await Promise.all([
      fs.promises.writeFile(imagePath, normalized),
      fs.promises.writeFile(audioPath, audio),
    ])

    const info = await probeAudio(audioPath)

    if (!info.hasAudio) {
      throw codedError('NO_AUDIO', 'El archivo citado no tiene audio')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del audio')
    }

    const timeout = Math.max(120000, Math.ceil(info.duration) * 1000)

    await runFfmpeg(photoAudioArgs({ imagePath, audioPath, outputPath }), timeout)

    const buffer = await fs.promises.readFile(outputPath)
    if (buffer.length === 0) {
      throw codedError('EMPTY_OUTPUT', 'El video generado esta vacío')
    }

    return { buffer, duration: info.duration }
  } finally {
    removeTempDir(dir)
  }
}
