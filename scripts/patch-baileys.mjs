import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const file = path.join(root, 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Socket', 'messages-send.js')

if (!fs.existsSync(file)) {
  console.log('[patch-baileys] messages-send.js no existe; se omite.')
  process.exit(0)
}

const before = 'await assertSessions(lids, true);'
const after = 'await assertSessions(lids);'

const source = fs.readFileSync(file, 'utf8')
if (source.includes(after)) {
  console.log('[patch-baileys] parche LID ya aplicado.')
  process.exit(0)
}

if (!source.includes(before)) {
  console.log('[patch-baileys] patrón no encontrado; revisa la versión de Baileys.')
  process.exit(0)
}

fs.writeFileSync(file, source.replace(before, after), 'utf8')
console.log('[patch-baileys] parche LID aplicado en messages-send.js.')
