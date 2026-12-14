import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

export function removeTempDir(dir) {
  if (!dir) return

  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch (error) {
    if (error?.code === 'EBUSY' || error?.code === 'EPERM') {
      const timer = setTimeout(() => {
        try {
          fs.rmSync(dir, { recursive: true, force: true })
        } catch {
        }
      }, 1500)
      if (typeof timer.unref === 'function') timer.unref()
      return
    }
    console.log(`[WARN] No pude borrar el temporal ${dir}: ${error.message}`)
  }
}

export function cleanTemp() {
  try {
    fs.mkdirSync(config.paths.temp, { recursive: true })

    for (const entry of fs.readdirSync(config.paths.temp)) {
      removeTempDir(path.join(config.paths.temp, entry))
    }
  } catch (error) {
    console.log(`[WARN] No pude limpiar la carpeta temporal: ${error.message}`)
  }
}

export function cleanExpiredTemp(maxAgeMs = 15 * 60 * 1000) {
  try {
    if (!fs.existsSync(config.paths.temp)) return
    const cutoff = Date.now() - Math.max(60000, Number(maxAgeMs) || 15 * 60 * 1000)

    for (const entry of fs.readdirSync(config.paths.temp)) {
      const target = path.join(config.paths.temp, entry)
      try {
        const stat = fs.statSync(target)
        if (stat.mtimeMs <= cutoff) removeTempDir(target)
      } catch {
      }
    }
  } catch (error) {
    console.log(`[WARN] No pude limpiar temporales expirados: ${error.message}`)
  }
}
