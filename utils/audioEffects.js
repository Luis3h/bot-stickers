import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import config from '../config.js'

// Efectos de audio para notas de voz. Los parametros se escriben en ingles y en
// cualquier orden ("earrape echo bass", "--pitch=1.4", "slow", ...). El comando
// .audio, la herramienta de la IA y el enrutador de lenguaje natural comparten
// este mismo vocabulario para no duplicar la traduccion de cada efecto.

const MIN_FACTOR = 0.5
const MAX_FACTOR = 2.0
const SAMPLE_RATE = 44100
const OUTPUT_BITRATE = '48k'
const FFMPEG_TIMEOUT_MS = 120000
const PROBE_TIMEOUT_MS = 30000

// Filtros fijos de cada efecto. earrape va siempre al final para saturar toda
// la mezcla (graves, eco, pitch...) y no solo una parte de la cadena.
const EARRAPE_FILTER = 'volume=20dB,acrusher=level_in=1:level_out=1:bits=4:mode=log:aa=1'
const BASS_FILTER = 'bass=g=22:f=110:w=0.6'
const ECHO_FILTER = 'aecho=0.8:0.9:1000:0.3'
const REVERSE_FILTER = 'areverse'

// Aliases que activan cada efecto sin valor numerico.
const EFFECT_ALIASES = new Map([
  ['earrape', 'earrape'],
  ['saturate', 'earrape'],
  ['saturated', 'earrape'],
  ['distort', 'earrape'],
  ['distortion', 'earrape'],
  ['bass', 'bass'],
  ['bassboost', 'bass'],
  ['bassboosted', 'bass'],
  ['echo', 'echo'],
  ['reverb', 'echo'],
  ['reverse', 'reverse'],
  ['reversed', 'reverse'],
  ['backwards', 'reverse'],
])

// Alias predefinidos: guardan el valor real para que la guia y los tests vean
// exactamente que factor se aplico.
const PITCH_ALIASES = new Map([
  ['chipmunk', 1.4],
  ['high', 1.4],
  ['deep', 0.75],
  ['demon', 0.75],
  ['low', 0.75],
])

const SPEED_ALIASES = new Map([
  ['fast', 1.4],
  ['slow', 0.75],
])

// Parametros que necesitan un numero ("pitch 1.2", "--speed=0.8", "tempo 1.5").
const VALUE_OPTIONS = new Map([
  ['pitch', 'pitch'],
  ['speed', 'speed'],
  ['tempo', 'speed'],
])

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function clampFactor(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Number(Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, number)).toFixed(3))
}

function factorOrOne(value) {
  const clamped = clampFactor(value)
  return clamped == null ? 1 : clamped
}

// Separa "pitch=1.4" en nombre y valor. Acepta "=" y ":" porque la gente (y la
// IA) escriben ambas formas.
function splitOption(token) {
  const match = token.match(/^([^=:]+)[=:](.*)$/)
  if (!match) return { name: token, value: null }
  return { name: match[1].trim(), value: match[2].trim() }
}

function numericValue(raw) {
  if (raw == null) return null
  const match = String(raw).replace(',', '.').match(/-?\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

// Parsea los argumentos en ingles en cualquier orden. Devuelve los efectos
// normalizados, la lista de flags reconocidos y las palabras que no se usaron
// (el comando las ignora; solo sirven para depurar).
export function parseAudioArgs(rawText) {
  const tokens = String(rawText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  const options = {
    earrape: false,
    bass: false,
    echo: false,
    reverse: false,
    pitch: null,
    speed: null,
    flags: [],
    unknown: [],
    notes: [],
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const raw = tokens[i]
    const token = raw.replace(/^[-–—]+/, '').toLowerCase()
    if (!token) continue

    const { name, value: inlineValue } = splitOption(token)

    const effect = EFFECT_ALIASES.get(name)
    if (effect) {
      options[effect] = true
      continue
    }

    if (PITCH_ALIASES.has(name)) {
      options.pitch = PITCH_ALIASES.get(name)
      continue
    }

    if (SPEED_ALIASES.has(name)) {
      options.speed = SPEED_ALIASES.get(name)
      continue
    }

    const option = VALUE_OPTIONS.get(name)
    if (option) {
      let value = inlineValue
      if (value == null && i + 1 < tokens.length) {
        const next = tokens[i + 1]
        // Si lo que sigue es otro flag ("pitch -echo"), falta el valor.
        const nextName = splitOption(next.replace(/^[-–—]+/, '').toLowerCase()).name
        const isFlag =
          EFFECT_ALIASES.has(nextName) ||
          PITCH_ALIASES.has(nextName) ||
          SPEED_ALIASES.has(nextName) ||
          VALUE_OPTIONS.has(nextName)

        if (!isFlag) {
          value = next
          i += 1
        }
      }

      const number = numericValue(value)
      if (number == null) {
        options.notes.push(`valor invalido para ${name}`)
        continue
      }

      const clamped = clampFactor(number)
      if (clamped !== number) {
        options.notes.push(`${name} ajustado al rango seguro ${MIN_FACTOR}-${MAX_FACTOR}`)
      }
      options[option] = clamped
      continue
    }

    options.unknown.push(token)
  }

  options.flags = audioEffectFlags(options)
  return options
}

// Los flags en ingles que representan los efectos activos. Se usan para el
// texto de .audio ("bass echo") y para los mensajes del bot.
export function audioEffectFlags(options = {}) {
  const flags = []
  if (options.earrape) flags.push('earrape')
  if (options.bass) flags.push('bass')
  if (options.echo) flags.push('echo')
  if (options.reverse) flags.push('reverse')

  if (Number.isFinite(options.pitch) && options.pitch !== 1) flags.push(`pitch ${options.pitch}`)
  if (Number.isFinite(options.speed) && options.speed !== 1) flags.push(`speed ${options.speed}`)

  return flags
}

export function hasAudioEffects(options) {
  return audioEffectFlags(options).length > 0
}

// atempo solo acepta [0.5, 2.0]; cuando el tempo compensado se sale de rango
// se encadenan varios atempo validos (0.25 = 0.5 * 0.5, 4 = 2 * 2).
function atempoChain(tempo) {
  const filters = []
  let remaining = tempo

  while (remaining < MIN_FACTOR - 1e-9) {
    filters.push(`atempo=${MIN_FACTOR.toFixed(3)}`)
    remaining /= MIN_FACTOR
  }

  while (remaining > MAX_FACTOR + 1e-9) {
    filters.push(`atempo=${MAX_FACTOR.toFixed(3)}`)
    remaining /= MAX_FACTOR
  }

  filters.push(`atempo=${remaining.toFixed(3)}`)
  return filters
}

// Cadena de filtros lista para "-af". Devuelve null si no hay efectos.
// pitch y speed se combinan: asetrate cambia el tono (y acelera), y atempo
// deshace esa aceleracion para que la velocidad final sea la pedida.
export function buildAudioFilterChain(options = {}) {
  const pitch = factorOrOne(options.pitch)
  const speed = factorOrOne(options.speed)
  const filters = []

  if (pitch !== 1 || speed !== 1) {
    const compensatedTempo = (speed / pitch).toFixed(3)
    filters.push(`asetrate=${SAMPLE_RATE}*${pitch}`, `aresample=${SAMPLE_RATE}`)
    filters.push(...atempoChain(Number(compensatedTempo)))
  }

  if (options.bass) filters.push(BASS_FILTER)
  if (options.echo) filters.push(ECHO_FILTER)
  if (options.reverse) filters.push(REVERSE_FILTER)

  // Siempre al final: satura la mezcla completa.
  if (options.earrape) filters.push(EARRAPE_FILTER)

  return filters.length ? filters.join(',') : null
}

function runProcess(command, args, timeout = FFMPEG_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      reject(codedError('TIMEOUT', 'El proceso de audio tardo demasiado'))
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
      finish(codedError('FFMPEG_FAILED', detail || `FFmpeg salio con codigo ${code}`))
    })
  })
}

async function probeSeconds(filePath) {
  try {
    const { stdout } = await runProcess(
      config.ffprobePath || 'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=nw=1:nk=1',
        filePath,
      ],
      PROBE_TIMEOUT_MS,
    )
    const seconds = Number(String(stdout).trim())
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  } catch {
    return 0
  }
}

// Procesa el archivo de entrada y deja en outputPath un OGG/Opus mono a 48 kbps,
// el formato que WhatsApp reproduce como nota de voz.
export async function processAudioWithEffects(inputPath, outputPath, rawArgsText) {
  if (!inputPath || !outputPath) {
    throw codedError('BAD_PATHS', 'Faltan las rutas de entrada o salida del audio')
  }

  const options = parseAudioArgs(rawArgsText)
  const filters = buildAudioFilterChain(options)

  if (!filters) {
    throw codedError('NO_EFFECTS', 'No hay efectos de audio validos')
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true })

  await runProcess(config.ffmpegPath || 'ffmpeg', [
    '-v', 'error',
    '-y',
    '-i', inputPath,
    '-vn', '-sn', '-dn',
    '-af', filters,
    '-c:a', 'libopus',
    '-b:a', OUTPUT_BITRATE,
    '-ac', '1',
    '-ar', '48000',
    '-f', 'ogg',
    outputPath,
  ])

  const stat = fs.statSync(outputPath)
  if (!stat.size) {
    throw codedError('EMPTY_OUTPUT', 'El audio procesado quedo vacio')
  }

  return {
    outputPath,
    filters,
    options,
    bytes: stat.size,
    seconds: await probeSeconds(outputPath),
  }
}
