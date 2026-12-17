import fs from 'node:fs'

// Actualiza o agrega claves en un archivo .env sin tocar el resto: conserva
// comentarios, orden y el tipo de salto de linea. Devuelve las claves escritas.
export function updateEnvFile(filePath, values) {
  const original = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const lines = original.split(/\r?\n/)
  const endsWithNewline = original === '' || original.endsWith('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()

  const pending = new Map(Object.entries(values).map(([key, value]) => [key, String(value)]))
  const written = []

  const next = lines.map((line) => {
    const match = /^\s*([A-Za-z0-9_]+)\s*=/.exec(line)
    const key = match?.[1]
    if (!key || !pending.has(key)) return line

    const value = pending.get(key)
    pending.delete(key)
    written.push(key)
    return `${key}=${value}`
  })

  for (const [key, value] of pending) {
    next.push(`${key}=${value}`)
    written.push(key)
  }

  fs.writeFileSync(filePath, next.join(eol) + (endsWithNewline ? eol : ''))
  return written
}
