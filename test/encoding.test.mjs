import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Este test existe porque utils/commands.js llego a tener emojis y acentos
// corruptos (el checkmark salia como tres caracteres raros): el bot reaccionaba
// con basura. Cualquier archivo escrito con la codificacion equivocada vuelve
// a caer aqui. En fuentes en espanol las letras A con tilde y los caracteres
// de control tipo U+FFFD nunca son legitimos.

const root = path.resolve(import.meta.dirname, '..')
const dirs = ['utils', 'commands', 'scripts', 'web', 'test', 'docs']
const files = ['index.js', 'config.js', 'README.md', 'PLAN.md', 'AGENTS.md', 'LICENSE'].map((name) => path.join(root, name))

function walk(dir) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(js|mjs|md)$/.test(entry.name)) files.push(full)
  }
}

for (const dir of dirs) walk(path.join(root, dir))

// Letras que en espanol nunca se usan sueltas (U+00C3, U+00C2) o una U+00E2
// seguida de los bytes/ligaduras tipicos del mojibake (checkmark y reloj
// corruptos). La U+00E2 sola es legitima en portugues (ãõçâêô), por eso solo
// se marca cuando viene seguida de esas secuencias.
const MOJIBAKE = /[\u00C3\u00C2\uFFFD]|\u00E2[\u0080-\u00BF\u0152-\u0153\u2018-\u2126]/u

test('el codigo fuente no tiene mojibake ni caracteres de reemplazo', () => {
  const problems = []

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    const relative = path.relative(root, file)
    const lines = text.split(/\r?\n/)

    lines.forEach((line, index) => {
      if (MOJIBAKE.test(line)) problems.push(`${relative}:${index + 1}: ${line.trim().slice(0, 80)}`)
    })
  }

  assert.deepEqual(problems, [])
})
