import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Fallback versionado: siempre existe aunque el sistema no tenga fuentes.
// Lato (SIL OFL) porque opentype.js 2.0.0 no puede medir Noto Sans.
export const BUNDLED_FONT = path.join(root, 'assets', 'fonts', 'Lato-Regular.ttf')

function windowsFontDir(env) {
  return env.WINDIR || env.SystemRoot || 'C:\\Windows'
}

export function detectPlatform({ platform = process.platform, env = process.env } = {}) {
  // Termux (Android) se reconoce por PREFIX o TERMUX_VERSION; el resto por os.platform().
  const isTermux = Boolean(env.TERMUX_VERSION) || /termux/i.test(String(env.PREFIX || ''))
  const isWindows = platform === 'win32' && !isTermux
  const isMac = platform === 'darwin'
  const isLinux = platform === 'linux' && !isTermux
  const isAndroid = platform === 'android' || isTermux

  let name = platform
  if (isTermux) name = 'termux'
  else if (isWindows) name = 'windows'
  else if (isMac) name = 'macos'
  else if (isLinux) name = 'linux'
  else if (isAndroid) name = 'android'

  return { name, isWindows, isTermux, isLinux, isMac, isAndroid }
}

export function fontCandidates(platformInfo = detectPlatform(), env = process.env) {
  const { isWindows, isAndroid, isMac } = platformInfo
  const prefix = String(env.PREFIX || '')
  const font = []
  const emoji = []

  if (isWindows) {
    const dir = path.join(windowsFontDir(env), 'Fonts')
    font.push(path.join(dir, 'arial.ttf'), path.join(dir, 'segoeui.ttf'))
    emoji.push(path.join(dir, 'seguiemj.ttf'))
  } else if (isAndroid) {
    if (prefix) {
      font.push(
        path.join(prefix, 'share', 'fonts', 'TTF', 'DejaVuSans.ttf'),
        path.join(prefix, 'share', 'fonts', 'truetype', 'dejavu', 'DejaVuSans.ttf'),
      )
      emoji.push(path.join(prefix, 'share', 'fonts', 'TTF', 'NotoColorEmoji.ttf'))
    }
    font.push('/system/fonts/Roboto-Regular.ttf', '/system/fonts/NotoSans-Regular.ttf')
    emoji.push('/system/fonts/NotoColorEmoji.ttf')
  } else if (isMac) {
    font.push(
      '/System/Library/Fonts/Supplemental/Arial.ttf',
      '/Library/Fonts/Arial.ttf',
      '/System/Library/Fonts/Helvetica.ttc',
    )
    emoji.push('/System/Library/Fonts/Apple Color Emoji.ttc')
  } else {
    font.push(
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      '/usr/share/fonts/TTF/DejaVuSans.ttf',
      '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
      '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
      '/usr/share/fonts/noto/NotoSans-Regular.ttf',
    )
    emoji.push(
      '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
      '/usr/share/fonts/noto/NotoColorEmoji.ttf',
    )
  }

  return { font, emoji }
}

export function resolveWriteFonts({
  platformInfo = detectPlatform(),
  env = process.env,
  exists = fs.existsSync,
  fallbackFontFile = BUNDLED_FONT,
} = {}) {
  const { font, emoji } = fontCandidates(platformInfo, env)
  const fontFile = font.find((file) => exists(file)) || fallbackFontFile
  const emojiFontFile = emoji.find((file) => exists(file)) || ''

  return {
    font: platformInfo.isWindows ? 'Arial' : 'sans-serif',
    fontFile,
    emojiFont: platformInfo.isWindows ? 'Segoe UI Emoji' : 'Noto Color Emoji',
    emojiFontFile,
  }
}

export function shouldOpenPanelBrowser({
  platform = process.platform,
  env = process.env,
  argv = process.argv,
} = {}) {
  // El panel solo abre el navegador en Windows; en el resto no hay comando portable.
  if (platform !== 'win32') return false

  const flag = String(env.NO_OPEN_PANEL || '').trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(flag)) return false
  if (env.NODE_TEST_CONTEXT) return false
  if (env.NODE_ENV === 'test') return false
  if (env.npm_lifecycle_event === 'test') return false
  if (argv.some((arg) => arg === '--test' || arg.startsWith('--test-'))) return false
  return true
}
