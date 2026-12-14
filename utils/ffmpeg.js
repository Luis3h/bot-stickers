import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import config from '../config.js'
import { removeTempDir } from './temp.js'

const execFileAsync = promisify(execFile)

const SIZE = 512
const FPS = 30
const AUDIO_BITRATE = '128k'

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

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'frame-'))

  try {
    const inputPath = path.join(dir, 'input')
    const outputPath = path.join(dir, 'frame.png')

    fs.writeFileSync(inputPath, video)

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

    const buffer = fs.readFileSync(outputPath)
    if (buffer.length === 0) {
      throw codedError('NO_FRAME', 'No pude extraer un fotograma del video')
    }

    return buffer
  } finally {
    removeTempDir(dir)
  }
}

export async function buildPhotoAudioVideo(image, audio) {
  if (!image || image.length === 0) {
    throw codedError('EMPTY_IMAGE', 'La foto esta vacia')
  }

  if (!audio || audio.length === 0) {
    throw codedError('EMPTY_AUDIO', 'El audio esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'fotoaudio-'))

  try {
    const imagePath = path.join(dir, 'photo.png')
    const audioPath = path.join(dir, 'audio')
    const outputPath = path.join(dir, 'video.mp4')

    const normalized = await sharp(image, { failOn: 'none' }).rotate().png().toBuffer()
    fs.writeFileSync(imagePath, normalized)
    fs.writeFileSync(audioPath, audio)

    const info = await probeAudio(audioPath)

    if (!info.hasAudio) {
      throw codedError('NO_AUDIO', 'El archivo citado no tiene audio')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del audio')
    }

    const filter = `scale=${SIZE}:${SIZE}:force_original_aspect_ratio=increase,crop=${SIZE}:${SIZE}`
    const timeout = Math.max(120000, Math.ceil(info.duration) * 1000)

    await runFfmpeg(
      [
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
        '2',
        '-preset',
        'veryfast',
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
      ],
      timeout,
    )

    const buffer = fs.readFileSync(outputPath)
    if (buffer.length === 0) {
      throw codedError('EMPTY_OUTPUT', 'El video generado esta vacio')
    }

    return { buffer, duration: info.duration }
  } finally {
    removeTempDir(dir)
  }
}
