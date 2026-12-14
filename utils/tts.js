import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import config from '../config.js'
import { removeTempDir } from './temp.js'

const execFileAsync = promisify(execFile)

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'
// Errores del motor principal donde tiene sentido probar el respaldo.
const FALLBACK_CODES = new Set(['NO_PYTHON', 'EDGE_FAILED', 'NO_AUDIO'])
const VOICE_RE = /^[A-Za-z]{2,4}(?:-[A-Za-z0-9]{2,8})*Neural$/
const PERCENT_RE = /^[+-]\d{1,3}%$/
const PITCH_RE = /^[+-]\d{1,4}Hz$/

function codedError(code, message, cause = null) {
  const error = new Error(message)
  error.code = code
  error.tts = true
  if (cause) error.cause = cause
  return error
}

function brief(text) {
  const line = String(text || '')
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean)
  return (line || '').slice(0, 200)
}

function prepareText(text, maxChars) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) {
    throw codedError('EMPTY_TEXT', 'Escribe el texto que quieres que diga o responde a un mensaje.')
  }

  const limit = Math.max(1, Number(maxChars) || 500)
  if (clean.length > limit) {
    throw codedError('TOO_LONG', `El texto es demasiado largo (${clean.length}/${limit} caracteres).`)
  }

  return clean
}

function resolveOptions(options) {
  const tts = config.tts || {}

  return {
    voice: String(options.voice || tts.voice || 'es-MX-JorgeNeural').trim(),
    rate: String(options.rate ?? tts.rate ?? '+0%'),
    volume: String(options.volume ?? tts.volume ?? '+0%'),
    pitch: String(options.pitch ?? tts.pitch ?? '+0Hz'),
    pythonPath: String(tts.pythonPath || 'python'),
    timeoutMs: Math.max(5000, Number(tts.timeoutMs) || 90000),
  }
}

function validateAdjustments(opts) {
  if (!VOICE_RE.test(opts.voice)) {
    throw codedError('INVALID_VOICE', `La voz "${opts.voice}" no parece válida.`)
  }
  if (!PERCENT_RE.test(opts.rate)) {
    throw codedError('INVALID_OPTION', `La velocidad "${opts.rate}" no es válida.`)
  }
  if (!PERCENT_RE.test(opts.volume)) {
    throw codedError('INVALID_OPTION', `El volumen "${opts.volume}" no es válido.`)
  }
  if (!PITCH_RE.test(opts.pitch)) {
    throw codedError('INVALID_OPTION', `El tono "${opts.pitch}" no es válido.`)
  }
}

// Motor principal: edge-tts (CLI de Python). Devuelve el MP3 sin procesar.
async function synthesizeEdge(text, opts) {
  validateAdjustments(opts)

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'tts-edge-'))

  try {
    const media = path.join(dir, 'voice.mp3')
    const args = [
      '-m',
      'edge_tts',
      '--text',
      text,
      '--voice',
      opts.voice,
      '--rate',
      opts.rate,
      '--volume',
      opts.volume,
      '--pitch',
      opts.pitch,
      '--no-progress',
      '--write-media',
      media,
    ]

    try {
      await execFileAsync(opts.pythonPath, args, {
        timeout: opts.timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      })
    } catch (error) {
      if (error?.code === 'ENOENT') {
        throw codedError('NO_PYTHON', `No encuentro Python (${opts.pythonPath}) para generar la voz.`, error)
      }
      const detail = brief(error?.stderr || error?.message)
      throw codedError('EDGE_FAILED', `No pude generar la voz con edge-tts${detail ? `: ${detail}` : '.'}`, error)
    }

    if (!fs.existsSync(media)) throw codedError('NO_AUDIO', 'edge-tts no devolvió audio.')

    const raw = fs.readFileSync(media)
    if (!raw.length) throw codedError('NO_AUDIO', 'edge-tts devolvió un audio vacío.')

    return raw
  } finally {
    removeTempDir(dir)
  }
}

// Respaldo: Gemini TTS por REST nativo (no por la capa OpenAI-compatible).
async function synthesizeGemini(text, fallback) {
  const keyEnv = fallback.apiKeyEnv || 'GEMINI_API_KEY'
  const apiKey = process.env[keyEnv]
  if (!apiKey) throw codedError('NO_API_KEY', `Falta ${keyEnv} para el respaldo de voz.`)

  const baseURL = String(fallback.baseURL || DEFAULT_GEMINI_BASE).replace(/\/+$/, '')
  const model = fallback.model || 'gemini-3.8-flash-lite-tts'
  const voice = fallback.voice || 'es-419-assistant-2'
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(5000, Number(fallback.timeoutMs) || 45000),
  )

  let response
  try {
    response = await fetch(`${baseURL}/models/${model}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { voice },
          },
        },
      }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw codedError('GEMINI_TIMEOUT', 'El respaldo de voz tardó demasiado.', error)
    }
    throw codedError('GEMINI_FAILED', 'No pude contactar el respaldo de voz.', error)
  } finally {
    clearTimeout(timer)
  }

  const body = await response.text()

  if (!response.ok) {
    let detail = ''
    try {
      detail = brief(JSON.parse(body)?.error?.message)
    } catch {
    }
    if (response.status === 429) throw codedError('QUOTA', 'El respaldo de voz está sin cuota ahora.')
    if (response.status === 401 || response.status === 403) {
      throw codedError('API_KEY_INVALID', 'La clave del respaldo de voz no es válida.')
    }
    throw codedError(
      'GEMINI_FAILED',
      `El respaldo de voz falló (${response.status})${detail ? `: ${detail}` : '.'}`,
    )
  }

  let data
  try {
    data = JSON.parse(body)
  } catch {
    throw codedError('BAD_RESPONSE', 'El respaldo de voz devolvió una respuesta inválida.')
  }

  const parts = data?.candidates?.[0]?.content?.parts || []
  const part = parts.find((item) => item?.inlineData?.data)
  if (!part) {
    const textPart = parts.find((item) => item?.text)
    throw codedError(
      'NO_AUDIO',
      textPart ? `El respaldo no generó audio: ${brief(textPart.text)}` : 'El respaldo no generó audio.',
    )
  }

  const raw = Buffer.from(part.inlineData.data, 'base64')
  if (!raw.length) throw codedError('NO_AUDIO', 'El respaldo devolvió un audio vacío.')
  return raw
}

// MP3 (edge-tts) o WAV (Gemini) -> Ogg/Opus mono para nota de voz de WhatsApp.
async function toOggOpus(raw, ext) {
  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'tts-ogg-'))

  try {
    const inputPath = path.join(dir, `voice.${ext}`)
    const outputPath = path.join(dir, 'voice.ogg')
    fs.writeFileSync(inputPath, raw)

    try {
      await execFileAsync(
        config.ffmpegPath || 'ffmpeg',
        [
          '-v',
          'error',
          '-y',
          '-i',
          inputPath,
          '-map',
          '0:a:0',
          '-ac',
          '1',
          '-c:a',
          'libopus',
          '-b:a',
          '48k',
          outputPath,
        ],
        { timeout: 60000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      )
    } catch (error) {
      throw codedError(
        'CONVERSION_FAILED',
        `No pude convertir la voz: ${brief(error?.stderr || error?.message)}`,
        error,
      )
    }

    const audio = fs.readFileSync(outputPath)
    if (!audio.length) throw codedError('EMPTY_OUTPUT', 'No pude convertir la voz a audio de WhatsApp.')

    let seconds = 0
    try {
      const { stdout } = await execFileAsync(
        config.ffprobePath || 'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath],
        { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true },
      )
      seconds = Math.max(0, Math.round(Number(String(stdout).trim()) || 0))
    } catch {
    }

    return { audio, seconds }
  } finally {
    removeTempDir(dir)
  }
}

export async function synthesizeSpeech(text, options = {}) {
  const tts = config.tts || {}
  if (tts.enabled === false) throw codedError('DISABLED', 'La generación de voz está desactivada.')

  const clean = prepareText(text, tts.maxChars)
  const opts = resolveOptions(options)
  const fallback = { ...(tts.fallback || {}) }
  const canFallback =
    fallback.enabled !== false && Boolean(process.env[fallback.apiKeyEnv || 'GEMINI_API_KEY'])

  let raw
  let source = 'edge'

  try {
    raw = await synthesizeEdge(clean, opts)
  } catch (error) {
    console.log(`[WARN] .tts falló con edge-tts: ${error.message}`)

    if (!FALLBACK_CODES.has(error?.code)) {
      throw codedError('TTS_FAILED', `No pude generar la voz: ${error.message}`, error)
    }

    if (!canFallback) {
      throw codedError('TTS_FAILED', `No pude generar la voz: ${error.message}`, error)
    }

    try {
      raw = await synthesizeGemini(clean, fallback)
      source = 'gemini'
      console.log('[OK] .tts usó el respaldo de Gemini')
    } catch (fallbackError) {
      console.log(`[WARN] .tts falló con el respaldo de Gemini: ${fallbackError.message}`)
      throw codedError(
        'TTS_FAILED',
        `No pude generar la voz. edge-tts: ${error.message} Respaldo: ${fallbackError.message}`,
        fallbackError,
      )
    }
  }

  const { audio, seconds } = await toOggOpus(raw, source === 'gemini' ? 'wav' : 'mp3')
  return { audio, seconds, source, chars: clean.length }
}
