import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { sendTracked } from './outgoing.js'
import { isCreatorMessage } from './roles.js'

const pending = new Map()

function pcConfig() {
  return config.ai?.pcTools || {}
}

function denied(output) {
  return { ok: false, output }
}

function normalized(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function inside(parent, target) {
  const relative = path.relative(parent, target)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function blockedPatterns() {
  return Array.isArray(pcConfig().blockedPaths) ? pcConfig().blockedPaths : []
}

function isBlocked(root, target) {
  const relative = normalized(path.relative(root, target))
  if (!relative) return false

  for (const rawPattern of blockedPatterns()) {
    const pattern = normalized(rawPattern).replace(/\/+$/, '')
    if (!pattern) continue
    if (relative === pattern || relative.startsWith(`${pattern}/`)) return true
    if (pattern.startsWith('.env') && relative.startsWith(pattern)) return true
  }

  return false
}

function checkBlocked(root, target) {
  if (isBlocked(root, target)) throw new Error('Ruta bloqueada por seguridad.')
}

function roots() {
  const configured = Array.isArray(pcConfig().allowedRoots) && pcConfig().allowedRoots.length
    ? pcConfig().allowedRoots
    : [config.paths.root]

  return configured
    .map((root) => path.resolve(config.paths.root || process.cwd(), String(root)))
    .filter(Boolean)
}

function realInside(root, target, targetExists) {
  const realRoot = fs.realpathSync(root)
  const checkPath = targetExists ? target : path.dirname(target)
  if (!fs.existsSync(checkPath)) return false
  const realCandidate = fs.realpathSync(checkPath)
  const candidateDirectory = targetExists ? realCandidate : realCandidate
  return inside(realRoot, candidateDirectory) || (targetExists ? false : inside(realRoot, realCandidate))
}

function resolveSafe(file, { mustExist = false } = {}) {
  if (typeof file !== 'string' || !file.trim() || file.includes('\0')) throw new Error('Ruta invalida.')
  const input = file.trim()

  for (const root of roots()) {
    const target = path.resolve(root, input)
    if (!inside(root, target)) continue

    checkBlocked(root, target)
    const exists = fs.existsSync(target)
    if (mustExist && !exists) throw new Error('El archivo no existe.')
    if (!realInside(root, target, exists)) throw new Error('La ruta sale del proyecto.')
    return { root, target }
  }

  throw new Error('La ruta esta fuera de los directorios permitidos.')
}

function relative(root, target) {
  return path.relative(root, target) || '.'
}

function maxReadBytes() {
  return Math.max(1, Number(pcConfig().maxReadBytes) || 200 * 1024)
}

function maxWriteBytes() {
  return Math.max(1, Number(pcConfig().maxWriteBytes) || 200 * 1024)
}

function byteLength(value) {
  return Buffer.byteLength(String(value || ''), 'utf8')
}

export async function pcList(args = {}) {
  try {
    const { root, target } = resolveSafe(args.dir || '.', { mustExist: true })
    if (!fs.statSync(target).isDirectory()) return denied('Esa ruta no es una carpeta.')
    const pattern = String(args.pattern || '').toLowerCase()
    const output = []

    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      const full = path.join(target, entry.name)
      if (entry.isSymbolicLink() || isBlocked(root, full)) continue
      if (pattern && !entry.name.toLowerCase().includes(pattern)) continue
      output.push(`${entry.isDirectory() ? '[dir]' : '[file]'} ${relative(root, full)}`)
      if (output.length >= 200) break
    }

    return { ok: true, output: output.join('\n') || '(sin resultados)' }
  } catch (error) {
    return denied(error.message)
  }
}

export async function pcRead(args = {}) {
  try {
    const { root, target } = resolveSafe(args.file, { mustExist: true })
    if (!fs.statSync(target).isFile()) return denied('Esa ruta no es un archivo.')
    const size = fs.statSync(target).size
    if (size > maxReadBytes()) return denied(`Archivo demasiado grande (maximo ${maxReadBytes()} bytes).`)

    const content = fs.readFileSync(target, 'utf8')
    if (content.includes('\0')) return denied('No puedo leer archivos binarios.')
    const lines = content.split(/\r?\n/)
    const offset = Math.max(1, Number(args.offset) || 1)
    const limit = Math.min(400, Math.max(1, Number(args.limit) || 400))
    const selected = lines.slice(offset - 1, offset - 1 + limit)
    const output = selected.map((line, index) => `${offset + index}: ${line}`).join('\n')

    return { ok: true, output, file: relative(root, target), totalLines: lines.length }
  } catch (error) {
    return denied(error.message)
  }
}

function searchDir(root, dir, query, results, maxResults) {
  if (results.length >= maxResults) return
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }

  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (results.length >= maxResults || entry.isSymbolicLink()) continue
    const full = path.join(dir, entry.name)
    if (isBlocked(root, full)) continue

    if (entry.isDirectory()) {
      searchDir(root, full, query, results, maxResults)
      continue
    }
    if (!entry.isFile()) continue

    try {
      if (fs.statSync(full).size > maxReadBytes()) continue
      const content = fs.readFileSync(full, 'utf8')
      if (content.includes('\0')) continue
      const lines = content.split(/\r?\n/)
      for (let index = 0; index < lines.length && results.length < maxResults; index += 1) {
        if (lines[index].toLowerCase().includes(query)) {
          results.push(`${relative(root, full)}:${index + 1}: ${lines[index].slice(0, 300)}`)
        }
      }
    } catch {
      // Skip unreadable files.
    }
  }
}

export async function pcSearch(args = {}) {
  try {
    const query = String(args.query || '').toLowerCase()
    if (!query) return denied('Falta query.')
    const { root, target } = resolveSafe(args.dir || '.', { mustExist: true })
    if (!fs.statSync(target).isDirectory()) return denied('Esa ruta no es una carpeta.')
    const maxResults = Math.min(200, Math.max(1, Number(args.maxResults) || 30))
    const results = []
    searchDir(root, target, query, results, maxResults)
    return { ok: true, output: results.join('\n') || '(sin resultados)' }
  } catch (error) {
    return denied(error.message)
  }
}

function pendingKey(message) {
  const key = message?.key || {}
  const chat = key.remoteJid || ''
  const sender = key.participant || key.participantAlt || key.remoteJid || ''
  return `${chat}:${sender}`
}

function storePending(message, action) {
  const key = pendingKey(message)
  pending.set(key, { ...action, createdAt: Date.now() })
  return {
    ok: true,
    pending: true,
    output: `Accion pendiente: ${action.description}\nResponde exactamente "si" para aplicar o "no" para cancelar. AUN NO se aplico.`,
  }
}

async function applyEdit(action) {
  const { root, target } = resolveSafe(action.args.file, { mustExist: true })
  checkBlocked(root, target)
  const original = fs.readFileSync(target, 'utf8')
  const oldString = String(action.args.oldString ?? '')
  const newString = String(action.args.newString ?? '')
  if (!oldString) return denied('oldString no puede estar vacio.')
  if (original.includes('\0')) return denied('No puedo editar archivos binarios.')

  const occurrences = original.split(oldString).length - 1
  if (!occurrences) return denied('No encontre oldString exacto en el archivo actual.')
  if (!action.args.replaceAll && occurrences !== 1) return denied(`oldString aparece ${occurrences} veces; usa replaceAll o mas contexto.`)

  const updated = action.args.replaceAll ? original.replaceAll(oldString, newString) : original.replace(oldString, newString)
  if (byteLength(updated) > maxWriteBytes()) return denied(`Resultado demasiado grande (maximo ${maxWriteBytes()} bytes).`)
  fs.writeFileSync(target, updated, 'utf8')
  return { ok: true, output: `Editado ${relative(root, target)}.` }
}

async function applyWrite(action) {
  const { root, target } = resolveSafe(action.args.file)
  checkBlocked(root, target)
  const exists = fs.existsSync(target)
  if (exists && !action.args.overwrite) return denied('El archivo ya existe; usa overwrite=true o pc_editar.')
  const content = String(action.args.content ?? '')
  if (byteLength(content) > maxWriteBytes()) return denied(`Contenido demasiado grande (maximo ${maxWriteBytes()} bytes).`)
  if (!fs.existsSync(path.dirname(target))) return denied('La carpeta destino no existe.')
  fs.writeFileSync(target, content, 'utf8')
  return { ok: true, output: `${exists ? 'Sobrescrito' : 'Creado'} ${relative(root, target)}.` }
}

export async function pcEdit(args = {}, ctx = {}) {
  try {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) return denied('Solo el creador puede editar archivos.')
    if (typeof args.oldString !== 'string' || args.oldString === '') return denied('oldString no puede estar vacio.')
    if (typeof args.newString !== 'string') return denied('Falta newString.')
    const { target } = resolveSafe(args.file, { mustExist: true })
    if (!fs.statSync(target).isFile()) return denied('Esa ruta no es un archivo.')

    if (pcConfig().requireConfirm !== false) {
      return storePending(ctx.message, {
        kind: 'edit',
        args: { ...args, replaceAll: args.replaceAll === true },
        description: `editar ${args.file}`,
      })
    }

    return await applyEdit({ args })
  } catch (error) {
    return denied(error.message)
  }
}

export async function pcWrite(args = {}, ctx = {}) {
  try {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) return denied('Solo el creador puede escribir archivos.')
    if (typeof args.content !== 'string') return denied('Falta content.')
    if (byteLength(args.content) > maxWriteBytes()) return denied(`Contenido demasiado grande (maximo ${maxWriteBytes()} bytes).`)
    const { target } = resolveSafe(args.file)
    const exists = fs.existsSync(target)
    if (exists && !fs.statSync(target).isFile()) return denied('Esa ruta no es un archivo.')
    if (exists && args.overwrite !== true) return denied('El archivo ya existe; usa overwrite=true o pc_editar.')

    if (pcConfig().requireConfirm !== false) {
      return storePending(ctx.message, {
        kind: 'write',
        args: { ...args, overwrite: args.overwrite === true },
        description: `${exists ? 'sobrescribir' : 'crear'} ${args.file}`,
      })
    }

    return await applyWrite({ args })
  } catch (error) {
    return denied(error.message)
  }
}

export async function handlePcPendingReply(sock, message, text) {
  const answer = String(text || '').trim().toLowerCase()
  if (answer !== 'si' && answer !== 'sí' && answer !== 'no') return false

  const key = pendingKey(message)
  const action = pending.get(key)
  if (!action) return false
  if (!(await isCreatorMessage(sock, message))) return false

  pending.delete(key)
  if (answer === 'no') {
    await sendTracked(sock, message.key.remoteJid, { text: 'Cancelado; no se aplico ningun cambio.' }, { quoted: message })
    return true
  }

  let result
  if (Date.now() - action.createdAt > (Number(config.moderation?.confirmTtlMs) || 90000)) {
    result = denied('La confirmacion expiro; vuelve a pedir la accion.')
  } else if (action.kind === 'edit') result = await applyEdit(action)
  else if (action.kind === 'write') result = await applyWrite(action)
  else result = denied('Accion pendiente invalida.')

  await sendTracked(sock, message.key.remoteJid, { text: result.output || 'Listo.' }, { quoted: message })
  return true
}
