# Portabilidad Linux/Termux Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el bot arranque en Linux/Termux sin rutas de Windows, con fuente de reserva incluida e instalador propio.

**Architecture:** Un módulo puro `utils/platform.js` detecta la plataforma y resuelve fuentes; `config.js`, `index.js` y `web/server.js` lo consumen. Se versiona Noto Sans como fallback y se agrega `scripts/install-termux.sh`. Todo se prueba con `node:test` sin Android ni fuentes del sistema.

**Tech Stack:** Node.js ESM (>= 20.12), `node:test`, bash.

**Spec:** `docs/superpowers/specs/2026-12-18-portabilidad-linux-termux-design.md`

## Global Constraints

- Node >= 20.12; el proyecto es ESM (`type: module`).
- Tests sin red, sin WhatsApp, sin ffmpeg, sin Android y sin depender de fuentes del sistema.
- Textos de usuario, comentarios y docs en español; identificadores en inglés.
- No tocar `auth/`, `data/`, `.env` ni `PLAN.md` (tiene cambios locales sin commitear).
- Los commits van por ruta explícita (`git add -- "ruta"`), sin `git add -A` y sin push.
- `npm test` debe pasar en Windows y en Ubuntu.

## Review Focus

- `PREFIX` presente fuera de Termux (Linux con `PREFIX=/usr`): no debe marcar Termux.
- `WINDIR`/`SystemRoot` ausente en Windows: debe caer en `C:\Windows`.
- Ninguna fuente del sistema (ni de emojis): `.write` usa el asset y los emojis no rompen.
- `NO_OPEN_PANEL` o contexto de test en Windows: no abrir el navegador.
- `npm install` falla en Termux (módulos nativos): el instalador debe salir con mensaje claro.

---

### Task 1: Fuente de reserva en `assets/fonts/`

**Files:**
- Create: `assets/fonts/NotoSans-Regular.ttf`
- Create: `assets/fonts/OFL.txt`

**Interfaces:**
- Produces: `assets/fonts/NotoSans-Regular.ttf`, ruta que usará `BUNDLED_FONT` en `utils/platform.js`.

- [ ] **Step 1: Descargar la fuente**

```powershell
New-Item -ItemType Directory -Force assets/fonts | Out-Null
curl.exe -L --fail -o assets/fonts/NotoSans-Regular.ttf https://raw.githubusercontent.com/googlefonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf
```

- [ ] **Step 2: Verificar que es un TTF real**

Run:

```powershell
$f = Get-Item assets/fonts/NotoSans-Regular.ttf
$bytes = [IO.File]::ReadAllBytes($f.FullName)[0..3]
"$($f.Length) bytes; magic: $([BitConverter]::ToString($bytes))"
```

Expected: más de 100000 bytes y magic `00-01-00-00` (TTF).

- [ ] **Step 3: Descargar la licencia OFL**

```powershell
curl.exe -L --fail -o assets/fonts/OFL.txt https://raw.githubusercontent.com/google/fonts/main/ofl/notosans/OFL.txt
```

Expected: `OFL.txt` menciona "SIL Open Font License".

- [ ] **Step 4: Commit**

```bash
git add -- assets/fonts/NotoSans-Regular.ttf assets/fonts/OFL.txt
git commit -m "assets: fuente Noto Sans de reserva para .write" -- assets/fonts/NotoSans-Regular.ttf assets/fonts/OFL.txt
```

---

### Task 2: `utils/platform.js` con detección, fuentes y navegador

**Files:**
- Create: `utils/platform.js`
- Test: `test/platform.test.mjs`

**Interfaces:**
- Consumes: `assets/fonts/NotoSans-Regular.ttf` (Task 1).
- Produces:
  - `BUNDLED_FONT: string`
  - `detectPlatform({ platform?, env? }) -> { name, isWindows, isTermux, isLinux, isMac, isAndroid }`
  - `fontCandidates(platformInfo?, env?) -> { font: string[], emoji: string[] }`
  - `resolveWriteFonts({ platformInfo?, env?, exists?, fallbackFontFile? }) -> { font, fontFile, emojiFont, emojiFontFile }`
  - `shouldOpenPanelBrowser({ platform?, env?, argv? }) -> boolean`

- [ ] **Step 1: Escribir los tests que fallan**

Crear `test/platform.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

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
  let seen = 0
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'linux', env: {} }),
    exists: () => {
      seen += 1
      return seen === 2
    },
  })
  assert.equal(seen, 2)
  assert.match(fonts.fontFile, /DejaVuSans\.ttf$/)
})

test('resolveWriteFonts: Termux nunca devuelve rutas de Windows', () => {
  const prefix = '/data/data/com.termux/files/usr'
  const fonts = resolveWriteFonts({
    platformInfo: detectPlatform({ platform: 'linux', env: { PREFIX: prefix } }),
    env: { PREFIX: prefix },
    exists: () => true,
  })
  assert.ok(!/^[A-Za-z]:[\\/]/.test(fonts.fontFile), fonts.fontFile)
  assert.ok(!fonts.fontFile.toLowerCase().includes('windows'), fonts.fontFile)
  assert.equal(fonts.fontFile.startsWith(prefix) || fonts.fontFile.startsWith('/system/'), true)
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
```

- [ ] **Step 2: Correr y ver que falla**

Run: `node --test test/platform.test.mjs`
Expected: FAIL con `Cannot find module '../utils/platform.js'`.

- [ ] **Step 3: Implementar `utils/platform.js`**

```js
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Fallback versionado: siempre existe aunque el sistema no tenga fuentes.
export const BUNDLED_FONT = path.join(root, 'assets', 'fonts', 'NotoSans-Regular.ttf')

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
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `node --test test/platform.test.mjs`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add -- utils/platform.js test/platform.test.mjs
git commit -m "feat: utilidades de plataforma y resolucion de fuentes" -- utils/platform.js test/platform.test.mjs
```

---

### Task 3: Conectar `config.js`, `index.js` y `web/server.js`

**Files:**
- Modify: `config.js`
- Modify: `index.js`
- Modify: `web/server.js`
- Test: `test/platform.test.mjs`

**Interfaces:**
- Consumes: `detectPlatform`, `resolveWriteFonts`, `shouldOpenPanelBrowser` (Task 2).
- Produces: `config.write.fontFile`, `config.write.emojiFontFile`, `config.panel.openBrowser`.

- [ ] **Step 1: Agregar el test de integración que falla**

En `test/platform.test.mjs`, agregar al final:

```js
import config from '../config.js'

test('config: la fuente de .write existe y el navegador solo se abre en Windows', () => {
  assert.equal(fs.existsSync(config.write.fontFile), true, `fuente ${config.write.fontFile}`)
  assert.equal(config.panel.openBrowser, process.platform === 'win32')
})
```

(Si el import queda arriba por estilo, no cambia el resultado.)

Run: `node --test test/platform.test.mjs`
Expected: FAIL en `config.panel.openBrowser` (hoy es `undefined`).

- [ ] **Step 2: Usar la detección en `config.js`**

En las importaciones:

```js
import { detectPlatform, resolveWriteFonts } from './utils/platform.js'

const platform = detectPlatform()
const writeFonts = resolveWriteFonts({ platformInfo: platform })
```

Eliminar `const windowsDir = ...` (ya no se usa) y reemplazar el bloque `write`:

```js
  write: {
    font: writeFonts.font,
    fontFile: writeFonts.fontFile,
    emojiFont: writeFonts.emojiFont,
    emojiFontFile: writeFonts.emojiFontFile,
    maxChars: 300,
    // .write: margen seguro del lienzo 512x512 y ajustes del sticker animado (estilo 6).
    padding: 28,
    animatedFps: 5,
    animatedMaxSize: 500 * 1024,
  },
```

En `panel`, agregar:

```js
    openBrowser: platform.isWindows,
```

- [ ] **Step 3: Respetar la decisión en `index.js`**

Cambiar `openBrowser: true,` por:

```js
    openBrowser: config.panel?.openBrowser !== false,
```

- [ ] **Step 4: Mover `shouldOpenPanelBrowser` a `platform.js` en `web/server.js`**

Importar:

```js
import { shouldOpenPanelBrowser } from '../utils/platform.js'
```

Borrar la función local `shouldOpenPanelBrowser()` (líneas 68-78). Dejar
`openPanelBrowser()` con su guard de `win32` intacto.

- [ ] **Step 5: Correr y ver que pasa**

Run: `node --test test/platform.test.mjs`
Expected: PASS.

Run: `npm test`
Expected: toda la suite PASS (sin regresiones).

- [ ] **Step 6: Commit**

```bash
git add -- config.js index.js web/server.js test/platform.test.mjs
git commit -m "feat: config detecta plataforma, fuentes y navegador" -- config.js index.js web/server.js test/platform.test.mjs
```

---

### Task 4: `scripts/install-termux.sh`

**Files:**
- Create: `scripts/install-termux.sh`
- Test: `test/termux-install.test.mjs`

**Interfaces:**
- Consumes: `package.json`, `.env.example`, `scripts/patch-baileys.mjs`.
- Produces: instalador invocable con `bash scripts/install-termux.sh [--check]`.

- [ ] **Step 1: Escribir el test que falla**

Crear `test/termux-install.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scriptPath = path.join(root, 'scripts', 'install-termux.sh')
const script = fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
const bash = spawnSync('bash', ['-c', 'true'], { stdio: 'ignore' })
const hasBash = !bash.error && bash.status === 0

test('install-termux.sh existe y es bash', () => {
  assert.equal(fs.existsSync(scriptPath), true)
  assert.match(script.split('\n')[0], /^#!.*bash/)
})

test('install-termux.sh instala dependencias, parchea Baileys y prepara .env', () => {
  assert.match(script, /pkg install/)
  assert.match(script, /npm install/)
  assert.match(script, /patch-baileys\.mjs/)
  assert.match(script, /\.env\.example/)
  assert.match(script, /process\.versions\.node/)
  assert.match(script, /20/)
})

test('install-termux.sh avisa si npm install falla', () => {
  assert.match(script, /npm install[\s\S]{0,300}build-essential/)
  assert.match(script, /npm install[\s\S]{0,300}exit 1/)
})

test(
  'install-termux.sh tiene sintaxis bash valida',
  { skip: hasBash ? false : 'bash no está disponible' },
  () => {
    const result = spawnSync('bash', ['-n', scriptPath], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  },
)
```

Run: `node --test test/termux-install.test.mjs`
Expected: FAIL (`install-termux.sh existe`).

- [ ] **Step 2: Crear `scripts/install-termux.sh`**

```bash
#!/usr/bin/env bash
# Instalador de PixelBot para Termux (Android).
# Uso: bash scripts/install-termux.sh [--check]
set -euo pipefail

cd "$(dirname "$0")/.."

CHECK_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --check|-c) CHECK_ONLY=1 ;;
    -h|--help) echo "Uso: bash scripts/install-termux.sh [--check]"; exit 0 ;;
    *) echo "Opcion desconocida: $arg"; exit 2 ;;
  esac
done

ok() { echo "[OK] $*"; }
note() { echo "[--] $*"; }
warn() { echo "[AVISO] $*"; }
fail() { echo "[X] $*"; }
has() { command -v "$1" >/dev/null 2>&1; }

if [ -z "${PREFIX:-}" ] || [ ! -d "${PREFIX:-}" ]; then
  fail "No parece Termux: falta la variable PREFIX."
  echo "     En Linux usa tu gestor de paquetes y luego 'npm install'."
  exit 1
fi

ok "Termux detectado en $PREFIX"

NODE_OK=0
if has node; then
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=12)?0:1)'; then
    NODE_OK=1
    ok "Node.js $(node -v)"
  else
    fail "Node.js $(node -v) es menor que 20.12."
  fi
else
  fail "Node.js no esta instalado."
fi

PKGS=()
[ "$NODE_OK" = 1 ] || PKGS+=(nodejs)
has ffmpeg || PKGS+=(ffmpeg)
has python || PKGS+=(python)
has git || PKGS+=(git)
has make || PKGS+=(build-essential)

has ffmpeg && ok "ffmpeg" || note "ffmpeg no encontrado: sin stickers de video, .ss, .mp3, .tts ni TikTok."
has ffprobe && ok "ffprobe" || note "ffprobe no encontrado: .mp3, .ss con audio y .tts pierden lectura de pistas."
has yt-dlp && ok "yt-dlp" || note "yt-dlp no encontrado: .yt, .youtube, .tiktok y descargas."
has python && ok "python" || note "python no encontrado: .tts sin edge-tts (queda el respaldo Gemini)."
has git && ok "git" || note "git no encontrado (solo hace falta para clonar o actualizar)."

if [ "$CHECK_ONLY" = 1 ]; then
  echo
  if [ "${#PKGS[@]}" -gt 0 ]; then
    echo "Comprobacion terminada. Falta instalar: ${PKGS[*]}"
  else
    echo "Comprobacion terminada. Todo lo necesario esta instalado."
  fi
  exit 0
fi

if [ "${#PKGS[@]}" -gt 0 ]; then
  echo
  echo "[..] pkg install -y ${PKGS[*]}"
  pkg install -y "${PKGS[@]}"
fi

if has python; then
  echo "[..] pip install -U yt-dlp edge-tts"
  python -m pip install --upgrade yt-dlp edge-tts || warn "pip fallo: .tts y las descargas pueden no funcionar."
fi

echo
echo "[..] npm install"
if ! npm install; then
  fail "npm install fallo. Si es por better-sqlite3 o sharp, instala build-essential y reintenta."
  exit 1
fi

# El postinstall ya parchea Baileys; se repite por si se salto (es idempotente).
node scripts/patch-baileys.mjs

if [ -f .env ]; then
  ok ".env ya existe (no se toca)."
elif [ -f .env.example ]; then
  cp .env.example .env
  warn "Se creo .env desde .env.example. Completa GEMINI_API_KEY antes de arrancar."
else
  warn "No hay .env.example: crea .env a mano."
fi

echo
if [ -t 0 ]; then
  read -r -p "Quieres arrancar el bot ahora? [s/N]: " START
  case "$START" in
    s|S|si|Si|SI|y|Y|yes) exec npm start ;;
  esac
fi
echo "Listo. Cuando quieras: npm start"
```

- [ ] **Step 3: Marcar el script como ejecutable**

```bash
git add -- scripts/install-termux.sh
git update-index --chmod=+x scripts/install-termux.sh
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `node --test test/termux-install.test.mjs`
Expected: PASS (o el test de sintaxis se salta si no hay bash).

- [ ] **Step 5: Commit**

```bash
git add -- test/termux-install.test.mjs
git commit -m "feat: instalador para Termux" -- scripts/install-termux.sh test/termux-install.test.mjs
```

---

### Task 5: Documentación y cierre del bloque

**Files:**
- Modify: `docs/INSTALL.md`
- Modify: `docs/CONFIGURATION.md`
- Modify: `docs/MEJORAS-PENDIENTES.md`

- [ ] **Step 1: Documentar Linux/Termux en `docs/INSTALL.md`**

Agregar después de la sección de arranque de Windows:

```markdown
## Linux y Termux (Android)

En Termux el instalador es el equivalente al de Windows:

```bash
pkg install -y git
git clone https://github.com/Luis3h/bot-stickers.git
cd bot-stickers
bash scripts/install-termux.sh
```

Comprueba Termux y Node 20.12+, instala `nodejs`, `ffmpeg`, `python`, `git` y
`build-essential`, actualiza `yt-dlp` y `edge-tts` por pip, corre `npm install`
(que parchea Baileys) y crea `.env` desde `.env.example` si no existe.

Para solo comprobar el entorno:

```bash
bash scripts/install-termux.sh --check
```

En Linux de escritorio instala Node, FFmpeg, yt-dlp y Python con tu gestor de
paquetes y luego corre `npm install`.

Notas de portabilidad:

- Las fuentes de `.write` se detectan por plataforma; si no hay ninguna en el
  sistema se usa la Noto Sans incluida en `assets/fonts/`.
- El panel web no abre el navegador automáticamente fuera de Windows.
```

- [ ] **Step 2: Actualizar `docs/CONFIGURATION.md`**

Cambiar las filas:

```markdown
| `write` | Fuente, emoji, máximo de caracteres y ajustes del sticker animado de `.write` | Arial en Windows; Noto Sans incluida como reserva |
| `panel` | Panel web local: host, puerto, token y si abre el navegador | `127.0.0.1:8787`, `PANEL_TOKEN`, solo Windows |
```

- [ ] **Step 3: Marcar el bloque 3 en `docs/MEJORAS-PENDIENTES.md`**

- `[x]` en los tres items de código.
- El criterio de aceptación queda `[ ]` con la nota
  `(pendiente: prueba manual en un Android físico)`.
- Actualizar la línea de estado: "Los bloques 1, 2 y 6 ya están implementados" →
  "Los bloques 1, 2 y 6 ya están implementados; del bloque 3 está el código y
  los tests, pendiente la prueba manual en Android."

- [ ] **Step 4: Verificación final**

Run: `npm test`
Expected: toda la suite PASS.

- [ ] **Step 5: Commit**

```bash
git add -- docs/INSTALL.md docs/CONFIGURATION.md docs/MEJORAS-PENDIENTES.md
git commit -m "docs: instalacion en Linux/Termux y bloque 3" -- docs/INSTALL.md docs/CONFIGURATION.md docs/MEJORAS-PENDIENTES.md
```
