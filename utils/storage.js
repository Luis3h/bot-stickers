import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

const PREFIX = 's-'
const SUFFIX = '.webp'
const MAX_NAME_CHARS = 60
const MAX_PATH_CHARS = 240

const stickersDir = config.paths.stickers

fs.mkdirSync(stickersDir, { recursive: true })

function normalizeName(rawName) {
  return String(rawName ?? '').trim()
}

function fileNameFor(name) {
  return `${PREFIX}${encodeURIComponent(name)}${SUFFIX}`
}

function nameFromFile(file) {
  if (!file.startsWith(PREFIX) || !file.endsWith(SUFFIX)) return null

  const encoded = file.slice(PREFIX.length, -SUFFIX.length)
  if (!encoded) return null

  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

function resolveName(rawName) {
  const name = normalizeName(rawName)

  if (!name) {
    return { ok: false, error: 'Escribe un nombre para el sticker.' }
  }

  if (Array.from(name).length > MAX_NAME_CHARS) {
    return {
      ok: false,
      error: `El nombre no puede superar los ${MAX_NAME_CHARS} caracteres.`,
    }
  }

  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return {
      ok: false,
      error: 'El nombre no puede tener saltos de linea ni caracteres de control.',
    }
  }

  const file = fileNameFor(name)
  const fullPath = path.join(stickersDir, file)

  if (fullPath.length > MAX_PATH_CHARS) {
    return {
      ok: false,
      error: 'El nombre es demasiado largo para guardarlo. Usa uno mas corto.',
    }
  }

  return { ok: true, name, file, path: fullPath }
}

export function saveSticker(rawName, buffer) {
  const resolved = resolveName(rawName)
  if (!resolved.ok) return resolved

  const replaced = fs.existsSync(resolved.path)
  fs.writeFileSync(resolved.path, buffer)

  return { ok: true, name: resolved.name, replaced }
}

export function readSticker(rawName) {
  const resolved = resolveName(rawName)
  if (!resolved.ok) return resolved

  if (!fs.existsSync(resolved.path)) {
    return { ok: false, error: `No encontre el sticker "${resolved.name}".` }
  }

  return {
    ok: true,
    name: resolved.name,
    buffer: fs.readFileSync(resolved.path),
  }
}

export function deleteSticker(rawName) {
  const resolved = resolveName(rawName)
  if (!resolved.ok) return resolved

  if (!fs.existsSync(resolved.path)) {
    return { ok: false, error: `No encontre el sticker "${resolved.name}".` }
  }

  fs.rmSync(resolved.path)
  return { ok: true, name: resolved.name }
}

export function stickerExists(rawName) {
  const resolved = resolveName(rawName)
  return resolved.ok && fs.existsSync(resolved.path)
}

export function listStickers() {
  return fs
    .readdirSync(stickersDir)
    .map(nameFromFile)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
}
