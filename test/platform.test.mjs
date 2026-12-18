import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import opentype from 'opentype.js'

import config from '../config.js'
import {
  BUNDLED_FONT,
  detectPlatform,
  resolveWriteFonts,
  shouldOpenPanelBrowser,
} from '../utils/platform.js'

test('detectPlatform: Windows', () => {
  const info = detectPlatform({ platform: 'win32', env: {} })
  assert.equal(info.name, 'windows')
  assert.equal(info.isWindows, true)
  assert.equal(info.isTermux, false)
})

test('detectPlatform: Termux por PREFIX tiene prioridad sobre linux', () => {
  const info = detectPlatform({
    platform: 'linux',
    env: { PREFIX: '/data/data/com.termux/files/usr' },
  })
  assert.equal(info.name, 'termux')
  assert.equal(info.isTermux, true)
  assert.equal(info.isWindows, false)
  assert.equal(info.isAndroid, true)
  assert.equal(info.isLinux, false)
})

test('detectPlatform: Termux por TERMUX_VERSION', () => {
  const info = detectPlatform({ platform: 'linux', env: { TERMUX_VERSION: '0.118.0' } })
  assert.equal(info.name, 'termux')
  assert.equal(info.isTermux, true)
})

test('detectPlatform: PREFIX generico fuera de Termux no marca Termux', () => {
  const info = detectPlatform({ platform: 'linux', env: { PREFIX: '/usr' } })
  assert.equal(info.name, 'linux')
  assert.equal(info.isTermux, false)
})

test('detectPlatform: Linux, macOS y Android', () => {
  assert.equal(detectPlatform({ platform: 'linux', env: {} }).name, 'linux')
  assert.equal(detectPlatform({ platform: 'darwin', env: {} }).name, 'macos')
  assert.equal(detectPlatform({ platform: 'android', env: {} }).isAndroid, true)
})

test('resolveWriteFonts: Windows usa Arial y Segoe UI Emoji', () => {
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'win32', env: { WINDIR: 'C:\\Windows' } }),
    env: { WINDIR: 'C:\\Windows' },
    exists: () => true,
  })
  assert.match(fonts.fontFile, /arial\.ttf$/i)
  assert.match(fonts.emojiFontFile, /seguiemj\.ttf$/i)
  assert.equal(fonts.font, 'Arial')
  assert.equal(fonts.emojiFont, 'Segoe UI Emoji')
})

test('resolveWriteFonts: Windows sin WINDIR cae en C:\\Windows', () => {
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'win32', env: {} }),
    env: {},
    exists: (file) => file.replace(/\//g, '\\').toLowerCase() === 'c:\\windows\\fonts\\arial.ttf',
  })
  assert.match(fonts.fontFile, /arial\.ttf$/i)
})

test('resolveWriteFonts: elige la primera fuente existente', () => {
  const chosen = '/usr/share/fonts/TTF/DejaVuSans.ttf'
  let calls = 0
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'linux', env: {} }),
    exists: (file) => {
      calls += 1
      return file === chosen
    },
  })
  assert.equal(fonts.fontFile, chosen)
  assert.ok(calls >= 2)
})

test('resolveWriteFonts: Termux nunca devuelve rutas de Windows', () => {
  const prefix = '/data/data/com.termux/files/usr'
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'linux', env: { PREFIX: prefix } }),
    env: { PREFIX: prefix },
    exists: () => true,
  })
  const normalized = fonts.fontFile.replace(/\\/g, '/')
  assert.ok(!/^[A-Za-z]:[\\/]/.test(fonts.fontFile), fonts.fontFile)
  assert.ok(!fonts.fontFile.toLowerCase().includes('windows'), fonts.fontFile)
  assert.equal(normalized.startsWith(prefix) || normalized.startsWith('/system/'), true)
})

test('resolveWriteFonts: sin fuentes del sistema usa el asset incluido', () => {
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'linux', env: {} }),
    exists: () => false,
  })
  assert.equal(fonts.fontFile, BUNDLED_FONT)
  assert.equal(fs.existsSync(BUNDLED_FONT), true)
  assert.equal(fonts.emojiFontFile, '')
})

test('shouldOpenPanelBrowser: solo abre en Windows fuera de tests', () => {
  assert.equal(shouldOpenPanelBrowser({ platform: 'win32', env: {}, argv: [] }), true)
  assert.equal(shouldOpenPanelBrowser({ platform: 'linux', env: {}, argv: [] }), false)
  assert.equal(shouldOpenPanelBrowser({ platform: 'darwin', env: {}, argv: [] }), false)
})

test('shouldOpenPanelBrowser: respeta NO_OPEN_PANEL y el contexto de test', () => {
  const win = { platform: 'win32', argv: [] }
  assert.equal(shouldOpenPanelBrowser({ ...win, env: { NO_OPEN_PANEL: '1' } }), false)
  assert.equal(shouldOpenPanelBrowser({ ...win, env: { NODE_TEST_CONTEXT: 'child-v8' } }), false)
  assert.equal(shouldOpenPanelBrowser({ ...win, env: { NODE_ENV: 'test' } }), false)
  assert.equal(shouldOpenPanelBrowser({ ...win, env: { npm_lifecycle_event: 'test' } }), false)
  assert.equal(shouldOpenPanelBrowser({ ...win, env: {}, argv: ['node', '--test'] }), false)
})

test('config: la fuente de .write existe y el navegador solo se abre en Windows', () => {
  assert.equal(fs.existsSync(config.write.fontFile), true, `fuente ${config.write.fontFile}`)
  assert.equal(config.panel.openBrowser, process.platform === 'win32')
})

test('BUNDLED_FONT: opentype.js puede medir texto con la fuente incluida', () => {
  const data = fs.readFileSync(BUNDLED_FONT)
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  const font = opentype.parse(buffer)
  const width = font.getAdvanceWidth('hola mundo áéíóú', 100)
  assert.ok(width > 0, `ancho ${width}`)
})
