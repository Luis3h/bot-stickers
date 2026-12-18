import { spawnSync } from 'node:child_process'
import config from '../config.js'

const DEFAULT_TIMEOUT_MS = 5000

// Sondea si un comando existe: basta con que el proceso arranque. Un binario
// que existe pero falla (codigo != 0) o tarda de mas sigue existiendo.
export function commandAvailable(
  cmd,
  { args = ['-version'], spawn = spawnSync, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  if (!cmd) return false

  try {
    const result = spawn(cmd, args, { stdio: 'ignore', timeout: timeoutMs, windowsHide: true })
    if (!result?.error) return true
    return result.error.code === 'ETIMEDOUT'
  } catch {
    return false
  }
}

// Herramientas externas que usa el bot y que comandos dependen de cada una.
export function dependencyChecks(settings = config) {
  const checks = [
    {
      name: 'ffmpeg',
      command: settings.ffmpegPath || 'ffmpeg',
      args: ['-version'],
      affects:
        'no se pueden crear stickers de video, montar videos ni convertir audio (.s, .ss, .mp3, .write animado, .fotoaudio, .audio, .tts, TikTok)',
    },
    {
      name: 'ffprobe',
      command: settings.ffprobePath || 'ffprobe',
      args: ['-version'],
      affects: 'no se puede leer la duracion ni las pistas de audio de los archivos (.mp3, .ss con audio, .tts)',
    },
    {
      name: 'yt-dlp',
      command: settings.ytDlpPath || 'yt-dlp',
      args: ['--version'],
      affects: 'no funcionan .yt, .youtube, .tiktok, .ss con enlaces ni las descargas',
    },
  ]

  if (settings.tts?.enabled) {
    checks.push({
      name: 'python',
      command: settings.tts.pythonPath || 'python',
      args: ['--version'],
      affects: 'no funciona .tts con edge-tts (si hay GEMINI_API_KEY, queda el respaldo de Gemini)',
    })
  }

  return checks
}

// Avisa en consola las dependencias que faltan y devuelve esa lista.
// No lanza: un fallo de la sonda se reporta como faltante.
export function checkDependencies({
  checks = dependencyChecks(),
  probe = commandAvailable,
  log = console.log,
} = {}) {
  const missing = []

  for (const check of checks) {
    let available = false
    try {
      available = probe(check.command, { args: check.args })
    } catch {
      available = false
    }

    if (available) continue
    missing.push(check)
    log(`[!] Falta ${check.name} en PATH: ${check.affects}`)
  }

  return missing
}
