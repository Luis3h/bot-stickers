import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Carga .env antes de que config.js lea las variables de acceso (JIDs, creador).
// Debe importarse como PRIMER import en los puntos de entrada (index.js y
// scripts que usen config.ai/allowedJids): los imports de ESM se evalúan en
// orden, y config.js lee process.env en cuanto se carga.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(path.join(root, '.env'))
  } catch {
  }
} else {
  console.warn(
    '[WARN] process.loadEnvFile no esta disponible (requiere Node >= 20.12): .env no se cargo.',
  )
}
