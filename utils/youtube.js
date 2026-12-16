import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { perfTool } from './perf.js'
import { removeTempDir } from './temp.js'
import { assertAllowedDownloadUrl } from './url.js'
import { extractYoutubeVideoId } from './ytmusic.js'

const execFileAsync = promisify(execFile)

const MAX_VIDEO_BYTES = 64 * 1024 * 1024
const DOWNLOAD_TIMEOUT = 300000

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function tooLargeError() {
  return codedError('TOO_LARGE', 'El video es demasiado grande')
}

export function extractYouTubeUrl(text) {
  const value = String(text ?? '').trim()
  if (!value) return null

  const direct = extractYoutubeVideoId(value)
  if (direct) return `https://www.youtube.com/watch?v=${direct}`

  for (const token of value.split(/\s+/)) {
    const cleaned = token.replace(/^[<(]+/, '').replace(/[>)!.,;:'"]+$/, '')
    const id = extractYoutubeVideoId(cleaned)
    if (id) return `https://www.youtube.com/watch?v=${id}`
  }

  return null
}

export async function downloadYouTubeVideo(url) {
  assertAllowedDownloadUrl(url)
  if (!extractYoutubeVideoId(String(url ?? '').trim())) {
    throw codedError('BAD_URL', 'El enlace no es de YouTube')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'youtube-'))

  try {
    const template = path.join(dir, 'video.%(ext)s')

    const args = [
      '--no-playlist',
      '--no-warnings',
      '--no-progress',
      '-f',
      'bv*[height<=480]+ba/b[height<=480]/b/worst',
      '--merge-output-format',
      'mp4',
      '--no-check-formats',
      '--force-ipv4',
      '-o',
      template,
      '--',
      url,
    ]

    try {
      await perfTool('yt-dlp', args, { site: 'YouTube', outputDir: dir }, () =>
        execFileAsync(
          config.ytDlpPath,
          args,
          { timeout: DOWNLOAD_TIMEOUT, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
        ),
      )
    } catch (error) {
      throw new Error(`yt-dlp fallo: ${error.message}`)
    }

    const fileName = fs
      .readdirSync(dir)
      .find((name) => name.startsWith('video.') && !name.endsWith('.part'))
    if (!fileName) throw new Error('yt-dlp no dejo ningun archivo')

    const filePath = path.join(dir, fileName)
    const stat = fs.statSync(filePath)

    if (stat.size === 0) throw new Error('El video descargado esta vacio')
    if (stat.size > MAX_VIDEO_BYTES) throw tooLargeError()

    return fs.readFileSync(filePath)
  } finally {
    removeTempDir(dir)
  }
}

export { MAX_VIDEO_BYTES }
