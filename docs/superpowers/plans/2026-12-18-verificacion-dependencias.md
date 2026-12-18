# Verificación de dependencias al arranque: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Avisar en consola, al arrancar, qué comandos quedan deshabilitados cuando falta `ffmpeg`, `ffprobe`, `yt-dlp` o `python` en PATH, sin bloquear el bot.

**Architecture:** Un módulo `utils/deps.js` con tres funciones puras y una sonda inyectable (`spawnSync` por defecto): `commandAvailable`, `dependencyChecks` y `checkDependencies`. `index.js` lo llama una vez antes de `start()`. Los tests simulan la sonda, sin binarios reales.

**Tech Stack:** Node.js ESM, `node:child_process.spawnSync`, `node:test` + `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-18-verificacion-dependencias-design.md`

## Global Constraints

- Texto visible y comentarios en español; identificadores en inglés.
- UTF-8 sin mojibake (lo valida `test/encoding.test.mjs`).
- Los tests no usan ffmpeg, yt-dlp, red ni `data/`.
- Las rutas de las herramientas salen de `config.js`: `ffmpegPath`, `ffprobePath`, `ytDlpPath`, `tts.pythonPath`.
- El chequeo nunca bloquea ni tumba el arranque: solo imprime avisos.

## Review Focus

- Un comando que existe pero sale con código distinto de 0 debe contar como disponible.
- Un comando que tarda más que el timeout debe contar como disponible y no colgar el arranque más de `timeoutMs` por dependencia.
- Si `spawn` lanza una excepción, el arranque sigue y esa dependencia se reporta faltante.
- Un nombre de comando vacío se reporta faltante sin intentar spawnear.
- Con TTS apagado, `python` no debe chequearse ni avisarse.

## Estructura de archivos

- Crear: `utils/deps.js` - sonda, lista de dependencias y avisos.
- Crear: `test/deps.test.mjs` - tests unitarios con sonda inyectada.
- Modificar: `index.js` - import y llamada antes de `start()`.
- Modificar: `docs/MEJORAS-PENDIENTES.md` - marcar el bloque 2 como hecho.

---

### Task 1: `utils/deps.js` con tests

**Files:**
- Create: `utils/deps.js`
- Test: `test/deps.test.mjs`

**Interfaces:**
- Produces:
  - `commandAvailable(cmd, { args = ['-version'], spawn = spawnSync, timeoutMs = 5000 } = {}) -> boolean`
  - `dependencyChecks(settings = config) -> Array<{ name: string, command: string, args: string[], affects: string }>`
  - `checkDependencies({ checks = dependencyChecks(), probe = commandAvailable, log = console.log } = {}) -> Array<check faltante>`

- [ ] **Step 1: Escribir los tests que fallan**

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDependencies, commandAvailable, dependencyChecks } from '../utils/deps.js'

const ok = () => ({ status: 0 })
const enoent = () => ({ status: null, error: Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }) })

test('commandAvailable: sin error cuenta como disponible', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: ok }), true)
})

test('commandAvailable: ENOENT cuenta como faltante', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: enoent }), false)
})

test('commandAvailable: un comando que sale con error sigue disponible', () => {
  assert.equal(commandAvailable('ffmpeg', { spawn: () => ({ status: 1 }) }), true)
})

test('commandAvailable: ETIMEDOUT cuenta como disponible', () => {
  const timeout = () => ({ error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) })
  assert.equal(commandAvailable('ffmpeg', { spawn: timeout }), true)
})

test('commandAvailable: si spawn lanza, es faltante', () => {
  const spawn = () => {
    throw new Error('boom')
  }
  assert.equal(commandAvailable('ffmpeg', { spawn }), false)
})

test('commandAvailable: comando vacio es faltante sin spawnear', () => {
  let called = false
  const spawn = () => {
    called = true
    return {}
  }
  assert.equal(commandAvailable('', { spawn }), false)
  assert.equal(called, false)
})

test('dependencyChecks: usa las rutas de config y omite python sin TTS', () => {
  const checks = dependencyChecks({
    ffmpegPath: 'C:/tools/ffmpeg.exe',
    ffprobePath: 'C:/tools/ffprobe.exe',
    ytDlpPath: 'C:/tools/yt-dlp.exe',
    tts: { enabled: false, pythonPath: 'C:/tools/python.exe' },
  })
  assert.deepEqual(
    checks.map((check) => check.name),
    ['ffmpeg', 'ffprobe', 'yt-dlp'],
  )
  assert.equal(checks[0].command, 'C:/tools/ffmpeg.exe')
})

test('dependencyChecks: incluye python con TTS activo', () => {
  const checks = dependencyChecks({
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    ytDlpPath: 'yt-dlp',
    tts: { enabled: true, pythonPath: 'py' },
  })
  const python = checks.find((check) => check.name === 'python')
  assert.equal(python.command, 'py')
})

test('checkDependencies: avisa solo los faltantes y los devuelve', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [
      { name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'los stickers de video' },
      { name: 'yt-dlp', command: 'yt-dlp', args: ['--version'], affects: 'las descargas' },
    ],
    probe: (cmd) => cmd === 'ffmpeg',
    log: (line) => logs.push(line),
  })
  assert.deepEqual(
    missing.map((check) => check.name),
    ['yt-dlp'],
  )
  assert.equal(logs.length, 1)
  assert.match(logs[0], /Falta yt-dlp en PATH/)
  assert.match(logs[0], /las descargas/)
})

test('checkDependencies: sin faltantes no imprime nada', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [{ name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'x' }],
    probe: () => true,
    log: (line) => logs.push(line),
  })
  assert.deepEqual(missing, [])
  assert.deepEqual(logs, [])
})

test('checkDependencies: si la sonda lanza, lo reporta faltante y sigue', () => {
  const logs = []
  const missing = checkDependencies({
    checks: [
      { name: 'ffmpeg', command: 'ffmpeg', args: ['-version'], affects: 'x' },
      { name: 'yt-dlp', command: 'yt-dlp', args: ['--version'], affects: 'y' },
    ],
    probe: (cmd) => {
      if (cmd === 'ffmpeg') throw new Error('boom')
      return true
    },
    log: (line) => logs.push(line),
  })
  assert.deepEqual(
    missing.map((check) => check.name),
    ['ffmpeg'],
  )
  assert.equal(logs.length, 1)
})
```

- [ ] **Step 2: Correr los tests y ver que fallan**

Run: `node --test test/deps.test.mjs`
Expected: FAIL porque `../utils/deps.js` no existe.

- [ ] **Step 3: Implementar `utils/deps.js`**

```js
import { spawnSync } from 'node:child_process'
import config from '../config.js'

const DEFAULT_TIMEOUT_MS = 5000

// Sondea si un comando existe: basta con que el proceso arranque. Un binario
// que existe pero falla (codigo != 0) o tarda de mas sigue existiendo.
export function commandAvailable(
  cmd,
  { args = ['-version'], spawn = spawnSync, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  if (!cmd) return false

  try {
    const result = spawn(cmd, args, { stdio: 'ignore', timeout: timeoutMs, windowsHide: true })
    if (!result?.error) return true
    return result.error.code === 'ETIMEDOUT'
  } catch {
    return false
  }
}

// Herramientas externas que usa el bot y que comandos dependen de cada una.
export function dependencyChecks(settings = config) {
  const checks = [
    {
      name: 'ffmpeg',
      command: settings.ffmpegPath || 'ffmpeg',
      args: ['-version'],
      affects:
        'no se pueden crear stickers de video, montar videos ni convertir audio (.s, .ss, .mp3, .write animado, .fotoaudio, .audio, .tts, TikTok)',
    },
    {
      name: 'ffprobe',
      command: settings.ffprobePath || 'ffprobe',
      args: ['-version'],
      affects: 'no se puede leer la duracion ni las pistas de audio de los archivos (.mp3, .ss con audio, .tts)',
    },
    {
      name: 'yt-dlp',
      command: settings.ytDlpPath || 'yt-dlp',
      args: ['--version'],
      affects: 'no funcionan .yt, .youtube, .tiktok, .ss con enlaces ni las descargas',
    },
  ]

  if (settings.tts?.enabled) {
    checks.push({
      name: 'python',
      command: settings.tts.pythonPath || 'python',
      args: ['--version'],
      affects: 'no funciona .tts con edge-tts (si hay GEMINI_API_KEY, queda el respaldo de Gemini)',
    })
  }

  return checks
}

// Avisa en consola las dependencias que faltan y devuelve esa lista.
// No lanza: un fallo de la sonda se reporta como faltante.
export function checkDependencies({
  checks = dependencyChecks(),
  probe = commandAvailable,
  log = console.log,
} = {}) {
  const missing = []

  for (const check of checks) {
    let available = false
    try {
      available = probe(check.command, { args: check.args })
    } catch {
      available = false
    }

    if (available) continue
    missing.push(check)
    log(`[!] Falta ${check.name} en PATH: ${check.affects}`)
  }

  return missing
}
```

- [ ] **Step 4: Correr los tests y ver que pasan**

Run: `node --test test/deps.test.mjs`
Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add utils/deps.js test/deps.test.mjs
git commit -m "feat: avisar dependencias externas faltantes"
```

---

### Task 2: Enganchar en el arranque y cerrar el bloque

**Files:**
- Modify: `index.js` (imports y arranque)
- Modify: `docs/MEJORAS-PENDIENTES.md`

**Interfaces:**
- Consumes: `checkDependencies()` de Task 1.

- [ ] **Step 1: Importar y llamar en `index.js`**

Agregar el import junto a los demás de `./utils/`:

```js
import { checkDependencies } from './utils/deps.js'
```

Y llamarlo justo antes de `start()`, después del log de arranque:

```js
console.log('Iniciando bot de stickers...')
checkDependencies()
```

- [ ] **Step 2: Verificar sintaxis y conexión de la llamada**

Run: `node --check index.js`
Expected: sin salida (sintaxis válida).

Run: `grep -n "checkDependencies()" index.js` (en PowerShell: `Select-String -Path index.js -Pattern "checkDependencies"`)
Expected: una coincidencia dentro del arranque, antes de `start().catch(...)`.

- [ ] **Step 3: Probar el criterio de aceptación a mano**

Run:

```bash
node --input-type=module -e "import('./utils/deps.js').then(({ checkDependencies }) => checkDependencies({ checks: [{ name: 'yt-dlp', command: 'yt-dlp-inexistente-xyz', args: ['--version'], affects: 'las descargas' }] }))"
```

Expected: imprime `[!] Falta yt-dlp en PATH: las descargas` y termina con código 0 (el bot no se cae).

- [ ] **Step 4: Marcar el bloque 2 en `docs/MEJORAS-PENDIENTES.md`**

Cambiar las tres casillas del bloque 2 a `[x]` y la línea de introducción para que no diga que todo sigue pendiente:

```markdown
Sugerencias registradas el 2026-12-18 para futuras sesiones. El bloque 2 ya está implementado; el resto sigue pendiente.
```

- [ ] **Step 5: Correr la suite completa**

Run: `npm test`
Expected: PASS, incluido `test/encoding.test.mjs`.

- [ ] **Step 6: Commit**

```bash
git add index.js docs/MEJORAS-PENDIENTES.md docs/superpowers/specs/2026-12-18-verificacion-dependencias-design.md docs/superpowers/plans/2026-12-18-verificacion-dependencias.md
git commit -m "feat: verificar dependencias al arrancar el bot"
```
