# Supervisión del proceso y watchdog portable

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar el bloque 1 de `docs/MEJORAS-PENDIENTES.md`: que `uncaughtException` termine el proceso con código distinto de 0 y que la supervisión del bot funcione en Linux/Termux, pm2 y systemd además de Windows.

**Architecture:** Un único motor de watchdog en Node (`scripts/watchdog.mjs`) que reutiliza el contrato de `data/health.json` y corre en cualquier plataforma. Alrededor, envoltorios finos: `scripts/watchdog.sh` para bash/Termux, `ecosystem.config.cjs` para pm2 y una unidad systemd. El watchdog de PowerShell se conserva para Windows.

**Tech Stack:** Node.js ESM (>= 20.12), `node:test`, `node:child_process`, sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-18-supervision-proceso-design.md`

## Global Constraints

- Node >= 20.12, ESM, sin dependencias nuevas.
- Comentarios y textos en español; identificadores en inglés (AGENTS.md).
- Tests unitarios: sin WhatsApp, sin red y sin ffmpeg; nunca tocan `data/`, `auth/` ni la SQLite real. Usar `fs.mkdtempSync(os.tmpdir())` y limpiar en `after()`.
- No editar `node_modules`.
- UTF-8 sin mojibake: `test/encoding.test.mjs` revisa `.js/.mjs/.md` de `utils`, `commands`, `scripts`, `web`, `test` e `index.js`.
- El watchdog debe funcionar igual en Windows, Linux y Termux usando solo APIs de Node.
- No hacer push ni subir versión sin pedir permiso (AGENTS.md).

## Review Focus

- `health.json` corrupto o con `heartbeatAt` inválido: un JSON roto debe contar como cuelgue, no tumbar al watchdog ni relanzar en falso.
- `heartbeatAt` en el futuro (reloj desincronizado): no debe matar al bot.
- Bot desconectado (no colgado) más de 3× el umbral: debe relanzarse igual, como hace el `.ps1`.
- Rutas con espacios en `--health`, `--log-dir` y el comando: el watchdog debe seguirlas funcionando en Windows y Linux.
- Comando que falla al instante: reintentos con backoff creciente, nunca un bucle sin espera.

---

### Task 1: Guardas de proceso

**Files:**
- Create: `utils/process-handlers.js`
- Modify: `index.js`
- Test: `test/process-handlers.test.mjs`

**Interfaces:**
- Produces: `registerProcessHandlers({ shutdownFatal, log = console.log }) -> void`. Ante `uncaughtException` loguea el error y llama `shutdownFatal(1)`; si esa función lanza o retorna, se sale con código 1 igual. Ante `unhandledRejection` solo loguea (el proceso sigue vivo).
- Produces: `shutdown(exitCode = 0)` en `index.js`; `SIGINT`/`SIGTERM` salen con 0.

- [ ] **Step 1: Write the failing test**

`test/process-handlers.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)

const run = (script) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    encoding: 'utf8',
  })

test('uncaughtException registra el error y sale con código 1', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: (code) => process.exit(code) })
setTimeout(() => { throw new Error('boom') }, 0)
`)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /Error no controlado/)
})

test('unhandledRejection solo loguea y el proceso sigue vivo', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: () => process.exit(99) })
Promise.reject(new Error('rechazo'))
setTimeout(() => { console.log('sigue vivo'); process.exit(0) }, 100)
`)
  assert.equal(result.status, 0)
  assert.match(result.stdout, /Promesa rechazada sin manejar/)
  assert.match(result.stdout, /sigue vivo/)
})

test('si la limpieza fatal falla, igual sale con código 1', () => {
  const result = run(`
import { registerProcessHandlers } from './utils/process-handlers.js'
registerProcessHandlers({ shutdownFatal: () => { throw new Error('limpieza rota') } })
setTimeout(() => { throw new Error('boom') }, 0)
`)
  assert.equal(result.status, 1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/process-handlers.test.mjs`
Expected: FAIL; el error menciona que no se puede encontrar `utils/process-handlers.js`.

- [ ] **Step 3: Create `utils/process-handlers.js`**

```js
// Guardas de proceso compartidas por el bot:
// - uncaughtException deja el proceso en estado indefinido: se sale con código
//   distinto de 0 para que el watchdog lo relance.
// - unhandledRejection solo se registra; el bot sigue vivo.
export function registerProcessHandlers({ shutdownFatal, log = console.log } = {}) {
  process.once('uncaughtException', (error) => {
    log('[ERROR] Error no controlado:', error)
    try {
      shutdownFatal?.(1)
    } finally {
      process.exit(1)
    }
  })

  process.on('unhandledRejection', (error) => {
    log('[ERROR] Promesa rechazada sin manejar:', error)
  })
}
```

- [ ] **Step 4: Wire it in `index.js`**

Reemplazar el par de handlers de `index.js` (hoy entre las líneas 309-315) por:

```js
// Un error no controlado deja el proceso en estado indefinido: se registra y
// se sale con código != 0 para que el watchdog lo relance. Un rechazo sin
// manejar solo se registra (el bot sigue vivo).
registerProcessHandlers({ shutdownFatal: shutdown })
```

Agregar el import junto a los demás de `utils/`:

```js
import { registerProcessHandlers } from './utils/process-handlers.js'
```

Y dar código de salida a `shutdown` (hoy siempre sale con 0):

```js
function shutdown(exitCode = 0) {
  // ... limpieza existente ...
  process.exit(exitCode)
}

process.once('SIGINT', () => shutdown(0))
process.once('SIGTERM', () => shutdown(0))
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test test/process-handlers.test.mjs`
Expected: `# fail 0` y los tres tests en `ok`.

- [ ] **Step 6: Commit**

```bash
git add index.js utils/process-handlers.js test/process-handlers.test.mjs
git commit -m "fix: uncaughtException sale con codigo distinto de 0"
```

### Task 2: Opciones y decisiones puras del watchdog

**Files:**
- Create: `scripts/watchdog.mjs`
- Test: `test/watchdog-options.test.mjs`

**Interfaces:**
- Produces: `parseWatchdogArgs(argv, { root = ROOT } = {})` → `{ command, healthFile, logDir, staleMs, checkMs, backoffs, minAliveMs }`.
  - Defaults: `command: 'npm start'`, `healthFile: <root>/data/health.json`, `logDir: <root>/logs`, `staleMs: 120000`, `checkMs: 30000`, `backoffs: [5000, 10000, 30000, 60000]`, `minAliveMs: 60000`.
  - Flags: `--command <texto>`, `--health <ruta>`, `--log-dir <ruta>`, `--stale-ms <n>`, `--check-ms <n>`, `--backoff <n,n,...>`, `--min-alive-ms <n>`, `--help`.
  - `--health` y `--log-dir` se resuelven con `path.resolve(root, valor)`.
  - Flag desconocido o valor no numérico: `throw new Error(...)` nombrando el flag.
- Produces: `healthVerdict(health, { staleMs, now = Date.now() })` → `{ stale: boolean, reason: string }`.
  - `null`, sin `heartbeatAt` o fecha inválida → `stale: true`.
  - `now - heartbeatAt > staleMs` → `stale: true`.
  - `connected === false` y `now - disconnectedAt > 3 * staleMs` → `stale: true` aunque el latido sea reciente.
  - Latido en el futuro (edad negativa) → `stale: false`.
- Produces: `nextBackoff(backoffs, index)` → `{ delayMs, nextIndex }`; `delayMs = backoffs[min(index, último)]`, `nextIndex = min(index + 1, último)`.
- El módulo debe poder importarse sin efectos secundarios (nada corre al importar).

- [ ] **Step 1: Write the failing test**

`test/watchdog-options.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { healthVerdict, nextBackoff, parseWatchdogArgs } from '../scripts/watchdog.mjs'

test('parseWatchdogArgs: valores por defecto', () => {
  const options = parseWatchdogArgs([], { root: 'bot-root' })
  assert.equal(options.command, 'npm start')
  assert.equal(options.healthFile, path.resolve('bot-root', 'data', 'health.json'))
  assert.equal(options.logDir, path.resolve('bot-root', 'logs'))
  assert.equal(options.staleMs, 120000)
  assert.equal(options.checkMs, 30000)
  assert.deepEqual(options.backoffs, [5000, 10000, 30000, 60000])
  assert.equal(options.minAliveMs, 60000)
})

test('parseWatchdogArgs: acepta todas las opciones', () => {
  const options = parseWatchdogArgs(
    [
      '--command', 'node index.js',
      '--health', 'tmp/health.json',
      '--log-dir', 'tmp/logs',
      '--stale-ms', '500',
      '--check-ms', '100',
      '--backoff', '100,200,300',
      '--min-alive-ms', '0',
    ],
    { root: 'bot-root' },
  )
  assert.equal(options.command, 'node index.js')
  assert.equal(options.healthFile, path.resolve('bot-root', 'tmp/health.json'))
  assert.equal(options.logDir, path.resolve('bot-root', 'tmp/logs'))
  assert.equal(options.staleMs, 500)
  assert.equal(options.checkMs, 100)
  assert.deepEqual(options.backoffs, [100, 200, 300])
  assert.equal(options.minAliveMs, 0)
})

test('parseWatchdogArgs: rechaza opciones desconocidas y valores inválidos', () => {
  assert.throws(() => parseWatchdogArgs(['--nope']), /--nope/)
  assert.throws(() => parseWatchdogArgs(['--stale-ms', 'abc']), /--stale-ms/)
  assert.throws(() => parseWatchdogArgs(['--backoff', '100,abc']), /--backoff/)
})

test('healthVerdict: sin latido o JSON roto cuenta como cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  assert.equal(healthVerdict(null, { staleMs: 1000, now }).stale, true)
  assert.equal(healthVerdict({}, { staleMs: 1000, now }).stale, true)
  assert.equal(healthVerdict({ heartbeatAt: 'no-es-fecha' }, { staleMs: 1000, now }).stale, true)
})

test('healthVerdict: latido reciente o del futuro no es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const recent = { heartbeatAt: new Date(now - 500).toISOString() }
  const future = { heartbeatAt: new Date(now + 5000).toISOString() }
  assert.equal(healthVerdict(recent, { staleMs: 1000, now }).stale, false)
  assert.equal(healthVerdict(future, { staleMs: 1000, now }).stale, false)
})

test('healthVerdict: latido viejo es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const verdict = healthVerdict(
    { heartbeatAt: new Date(now - 1500).toISOString() },
    { staleMs: 1000, now },
  )
  assert.equal(verdict.stale, true)
  assert.match(verdict.reason, /latido/i)
})

test('healthVerdict: desconectado más de 3x el umbral es cuelgue', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const base = { heartbeatAt: new Date(now).toISOString(), connected: false }
  const short = { ...base, disconnectedAt: new Date(now - 2000).toISOString() }
  const long = { ...base, disconnectedAt: new Date(now - 3001).toISOString() }
  assert.equal(healthVerdict(short, { staleMs: 1000, now }).stale, false)
  assert.equal(healthVerdict(long, { staleMs: 1000, now }).stale, true)
})

test('nextBackoff: escala y se clampa en el último valor', () => {
  assert.deepEqual(nextBackoff([100, 200], 0), { delayMs: 100, nextIndex: 1 })
  assert.deepEqual(nextBackoff([100, 200], 1), { delayMs: 200, nextIndex: 1 })
  assert.deepEqual(nextBackoff([100, 200], 9), { delayMs: 200, nextIndex: 1 })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/watchdog-options.test.mjs`
Expected: FAIL; no se puede encontrar `scripts/watchdog.mjs`.

- [ ] **Step 3: Implement the exports in `scripts/watchdog.mjs`**

Al tope del archivo, calcular la raíz del repo desde `import.meta.url`:

```js
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
```

Implementar `parseWatchdogArgs`, `healthVerdict` y `nextBackoff` con las firmas y valores exactos del bloque Interfaces. `healthVerdict` compara `Date.parse(...)` y trata `Number.isNaN` como latido inválido. No ejecutar nada al importar todavía.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchdog-options.test.mjs`
Expected: `# fail 0` y los ocho tests en `ok`.

- [ ] **Step 5: Commit**

```bash
git add scripts/watchdog.mjs test/watchdog-options.test.mjs
git commit -m "feat: opciones y decisiones del watchdog portable"
```

### Task 3: Supervisor del watchdog

**Files:**
- Modify: `scripts/watchdog.mjs`
- Test: `test/watchdog-supervisor.test.mjs`

**Interfaces:**
- Consumes: `parseWatchdogArgs`, `healthVerdict`, `nextBackoff` de la Task 2.
- Produces: CLI `node scripts/watchdog.mjs [--command ...] [--health ...] [--log-dir ...] [--stale-ms ...] [--check-ms ...] [--backoff ...] [--min-alive-ms ...]`.
  - Lanza el comando con shell en la raíz del repo y redirige stdout/stderr al log diario `<logDir>/bot-YYYY-MM-DD.log` (junto con las líneas `[WATCHDOG]`).
  - Si el hijo sale: espera el backoff y relanza; si vivió al menos `minAliveMs`, el backoff vuelve a empezar.
  - Si `healthVerdict` marca cuelgue: mata el árbol del hijo, resetea el backoff y relanza.
  - `SIGINT`/`SIGTERM`: mata el árbol del hijo y sale con 0.

- [ ] **Step 1: Write the failing test**

`test/watchdog-supervisor.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const watchdog = path.join(root, 'scripts', 'watchdog.mjs')

const fakeBotSource = `
import fs from 'node:fs'
import path from 'node:path'
const dir = process.argv[2]
fs.appendFileSync(path.join(dir, 'pids.txt'), process.pid + '\\n')
const health = path.join(dir, 'health.json')
const beat = () => fs.writeFileSync(health, JSON.stringify({
  heartbeatAt: new Date().toISOString(),
  connected: true,
  pid: process.pid,
}))
beat()
if (process.env.FAKE_HANG !== '1') setInterval(beat, 50)
setInterval(() => {}, 1000)
`

function makeTemp(prefix = 'watchdog-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function readPids(dir) {
  try {
    return fs
      .readFileSync(path.join(dir, 'pids.txt'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map(Number)
  } catch {
    return []
  }
}

async function waitFor(predicate, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timeout esperando: ${label}`)
}

function startWatchdog(dir, { hang = false } = {}) {
  const fakeBot = path.join(dir, 'fake-bot.mjs')
  fs.writeFileSync(fakeBot, fakeBotSource)
  return spawn(
    process.execPath,
    [
      watchdog,
      '--command', `node "${fakeBot}" "${dir}"`,
      '--health', path.join(dir, 'health.json'),
      '--log-dir', path.join(dir, 'logs'),
      '--stale-ms', '1200',
      '--check-ms', '300',
      '--backoff', '200,200',
      '--min-alive-ms', '0',
    ],
    {
      cwd: root,
      stdio: 'ignore',
      env: { ...process.env, FAKE_HANG: hang ? '1' : '0' },
    },
  )
}

function stopWatchdog(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(child.pid, 'SIGTERM')
    } catch {}
  }
}

test('relanza el bot cuando lo matan a la fuerza', async (t) => {
  const dir = makeTemp()
  const child = startWatchdog(dir)
  t.after(() => {
    stopWatchdog(child)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque')
  process.kill(readPids(dir)[0], 'SIGKILL')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento tras la muerte')
  assert.ok(fs.readdirSync(path.join(dir, 'logs')).some((file) => /^bot-.*\.log$/.test(file)))
})

test('relanza el bot cuando deja de latir', async (t) => {
  const dir = makeTemp()
  const child = startWatchdog(dir, { hang: true })
  t.after(() => {
    stopWatchdog(child)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento por cuelgue', 20000)
})

test('funciona con rutas que tienen espacios', async (t) => {
  const base = makeTemp()
  const dir = path.join(base, 'con espacio')
  fs.mkdirSync(dir)
  const child = startWatchdog(dir)
  t.after(() => {
    stopWatchdog(child)
    fs.rmSync(base, { recursive: true, force: true })
  })

  await waitFor(() => readPids(dir).length >= 1, 'primer arranque con espacios')
  process.kill(readPids(dir)[0], 'SIGKILL')
  await waitFor(() => readPids(dir).length >= 2, 'relanzamiento con espacios')
})

test('un comando que falla al instante no se relanza en bucle sin espera', async (t) => {
  const dir = makeTemp()
  fs.writeFileSync(
    path.join(dir, 'crash-bot.mjs'),
    `import fs from 'node:fs'
import path from 'node:path'
fs.appendFileSync(path.join(process.argv[2], 'pids.txt'), process.pid + '\\n')
process.exit(1)
`,
  )
  const child = spawn(
    process.execPath,
    [
      watchdog,
      '--command', `node "${path.join(dir, 'crash-bot.mjs')}" "${dir}"`,
      '--health', path.join(dir, 'health.json'),
      '--log-dir', path.join(dir, 'logs'),
      '--stale-ms', '1200',
      '--check-ms', '300',
      '--backoff', '300,300',
      '--min-alive-ms', '0',
    ],
    { cwd: root, stdio: 'ignore' },
  )
  t.after(() => {
    stopWatchdog(child)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  await waitFor(() => readPids(dir).length >= 2, 'dos intentos')
  await new Promise((resolve) => setTimeout(resolve, 1000))
  const attempts = readPids(dir).length
  assert.ok(attempts <= 8, `demasiados relanzamientos seguidos: ${attempts}`)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern="relanza el bot cuando lo matan" test/watchdog-supervisor.test.mjs`
Expected: FAIL con `Timeout esperando: primer arranque` (el CLI todavía no supervisa nada).

- [ ] **Step 3: Implement the supervisor in `scripts/watchdog.mjs`**

Implementar `runWatchdog(options)` con:

- `spawn(options.command, { cwd: ROOT, shell: true, stdio: ['ignore', fd, fd], detached: process.platform !== 'win32' })`, abriendo el log diario con `fs.openSync(file, 'a')` y cerrándolo después del spawn.
- `killTree(child)`: en Windows `spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])`; en el resto `process.kill(-child.pid, 'SIGKILL')` con fallback a `child.kill('SIGKILL')`.
- Estado `child`, `backoffIndex`, `startedAt`, `restartTimer`, `nextCheck`, `stopping`.
- En `child.on('exit')`: si no se está saliendo, calcular backoff con `nextBackoff` (resetear a 0 si vivió `>= minAliveMs`) y reprogramar `startChild` con `setTimeout`.
- Chequeo periódico (`setInterval` de `Math.max(50, Math.min(checkMs, 1000))`) que respeta `nextCheck` (gracia tras cada arranque) y, si `healthVerdict` da `stale`, loguea el motivo, resetea el backoff y mata el árbol.
- `SIGINT`/`SIGTERM` → `stopping = true`, limpiar timers, `killTree(child)` y `process.exit(0)`.
- `process.once('exit', () => killTree(child))` como red de seguridad.
- Al final del archivo, ejecutar solo si es el módulo principal:

```js
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (isMain) runWatchdog(parseWatchdogArgs(process.argv.slice(2)))
```

(`pathToFileURL` viene de `node:url`.)

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchdog-supervisor.test.mjs`
Expected: `# fail 0` y los cuatro tests en `ok`.

- [ ] **Step 5: Commit**

```bash
git add scripts/watchdog.mjs test/watchdog-supervisor.test.mjs
git commit -m "feat: supervisor del watchdog portable"
```

### Task 4: Envoltorios bash, pm2 y systemd

**Files:**
- Create: `scripts/watchdog.sh`
- Create: `ecosystem.config.cjs`
- Create: `scripts/systemd/bot-stickers.service`
- Modify: `package.json`
- Modify: `docs/INSTALL.md`
- Test: `test/watchdog-deploy.test.mjs`

**Interfaces:**
- Produces: script npm `watchdog:portable` → `node scripts/watchdog.mjs`.
- Produces: app pm2 `bot-stickers` que ejecuta `scripts/watchdog.mjs` con `autorestart: true`.
- Produces: unidad systemd `bot-stickers.service` con `Restart=always` que ejecuta `node scripts/watchdog.mjs`.

- [ ] **Step 1: Write the failing test**

`test/watchdog-deploy.test.mjs`:

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const require = createRequire(import.meta.url)

test('pm2 supervisa el watchdog', () => {
  const ecosystem = require('../ecosystem.config.cjs')
  const app = ecosystem.apps[0]
  assert.equal(app.script, 'scripts/watchdog.mjs')
  assert.equal(app.autorestart, true)
})

test('systemd reinicia siempre el watchdog', () => {
  const unit = fs.readFileSync(path.join(root, 'scripts', 'systemd', 'bot-stickers.service'), 'utf8')
  assert.match(unit, /^Restart=always$/m)
  assert.match(unit, /^ExecStart=.*watchdog\.mjs$/m)
})

test('watchdog.sh ejecuta el núcleo Node y es bash válido', (t) => {
  const script = path.join(root, 'scripts', 'watchdog.sh')
  const source = fs.readFileSync(script, 'utf8')
  assert.match(source, /watchdog\.mjs/)
  const bash = spawnSync('bash', ['--version'], { encoding: 'utf8' })
  if (bash.error || bash.status !== 0) return t.skip('bash no disponible en esta plataforma')
  const check = spawnSync('bash', ['-n', script], { encoding: 'utf8' })
  assert.equal(check.status, 0, check.stderr)
})

test('package.json expone el watchdog portable', () => {
  const pkg = require('../package.json')
  assert.equal(pkg.scripts['watchdog:portable'], 'node scripts/watchdog.mjs')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/watchdog-deploy.test.mjs`
Expected: FAIL; faltan `ecosystem.config.cjs`, la unidad systemd, `watchdog.sh` y el script npm.

- [ ] **Step 3: Create the wrappers and docs**

`scripts/watchdog.sh` (guardar con permisos de ejecución: `git add --chmod=+x scripts/watchdog.sh`):

```bash
#!/usr/bin/env bash
# Envoltorio del watchdog portable para Linux/Termux.
# Uso: bash scripts/watchdog.sh [--command "npm start"] [--stale-ms 120000] ...
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$DIR/watchdog.mjs" "$@"
```

`ecosystem.config.cjs`:

```js
module.exports = {
  apps: [
    {
      name: 'bot-stickers',
      // pm2 vigila al watchdog, que a su vez reinicia el bot si el proceso
      // muere o si deja de latir en data/health.json.
      script: 'scripts/watchdog.mjs',
      interpreter: 'node',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 30,
      min_uptime: '60s',
      restart_delay: 5000,
      out_file: 'logs/pm2-out.log',
      error_file: 'logs/pm2-error.log',
      time: true,
    },
  ],
}
```

`scripts/systemd/bot-stickers.service`:

```ini
# Unidad systemd para el bot de stickers.
# 1) Ajusta User, WorkingDirectory y ExecStart a tu instalación.
# 2) sudo cp scripts/systemd/bot-stickers.service /etc/systemd/system/
# 3) sudo systemctl daemon-reload && sudo systemctl enable --now bot-stickers

[Unit]
Description=Bot de stickers de WhatsApp
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=TU_USUARIO
WorkingDirectory=/ruta/a/bot-stickers
ExecStart=/usr/bin/env node scripts/watchdog.mjs
Restart=always
RestartSec=10
# El watchdog ya reinicia al bot con backoff; systemd reinicia al watchdog.
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

En `package.json`, junto a `watchdog`:

```json
"watchdog:portable": "node scripts/watchdog.mjs",
```

En `docs/INSTALL.md`, dentro de "Opcional: panel y watchdog", debajo de la línea del watchdog de Windows:

```md
  - **Linux/Termux:** `npm run watchdog:portable` (o `bash scripts/watchdog.sh`). El `.ps1` es solo para Windows.
  - **pm2:** `pm2 start ecosystem.config.cjs` (pm2 vigila al watchdog y el watchdog al bot).
  - **systemd:** copia `scripts/systemd/bot-stickers.service` a `/etc/systemd/system/`, ajusta usuario y rutas, y ejecuta `sudo systemctl enable --now bot-stickers`.
  - En Termux, arranca el watchdog desde `~/.bashrc` o con `termux-services` para que sobreviva al cierre de la sesión.
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchdog-deploy.test.mjs`
Expected: `# fail 0`; el test de bash sale `# SKIP` en Windows y corre en Linux/CI.

- [ ] **Step 5: Run the whole suite**

Run: `npm test`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add scripts/watchdog.sh ecosystem.config.cjs scripts/systemd/bot-stickers.service package.json docs/INSTALL.md test/watchdog-deploy.test.mjs
git commit -m "feat: variantes bash, pm2 y systemd del watchdog"
```

## Verificación pendiente fuera de esta máquina

pm2 y systemd no existen en Windows, así que el criterio de aceptación "matar
el proceso y ver que el watchdog lo levanta" se verifica automáticamente para
el modo bash/Node (que es el que usan ambos) y los pasos manuales para pm2 y
systemd quedan documentados en `docs/INSTALL.md`. Anotarlo en la entrega.
