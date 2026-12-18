# Diseño: verificación de dependencias al arranque

Fecha: 2026-12-18

## Intención

Que al arrancar el bot se avise en consola si falta una herramienta externa
(`ffmpeg`, `ffprobe`, `yt-dlp`, `python`) en PATH, diciendo qué comandos quedan
deshabilitados. Hoy el bot arranca igual y el usuario descubre el faltante recién
cuando un comando falla con un ENOENT poco claro. El aviso no debe bloquear el
arranque.

## Alcance

Dentro:

- `utils/deps.js`: sonda de comandos y armado de los avisos.
- Llamada en `index.js` antes de `start()`.
- Tests unitarios en `test/deps.test.mjs` con sonda inyectada (sin herramientas reales).

Fuera:

- Instalar dependencias o deshabilitar comandos de verdad: solo se avisa.
- Portabilidad de rutas y fuentes (bloque 3 de `docs/MEJORAS-PENDIENTES.md`).
- Supervisión del proceso y watchdog (bloque 1).

## Restricciones

- Los nombres/rutas salen de `config.js` (`ffmpegPath`, `ffprobePath`, `ytDlpPath`,
  `tts.pythonPath`), no de literales, para respetar paths personalizados.
- `python` solo se chequea si `config.tts.enabled` es true (hoy solo lo usa `.tts`).
- Los tests no deben necesitar ffmpeg, yt-dlp ni red: la sonda se inyecta.
- El proyecto corre en Windows pero el chequeo usa `spawnSync`, que es portable.

## Enfoques considerados

- **A. `utils/deps.js` + llamada en `index.js` + tests (elegido).** Lógica aislada,
  testeable sin binarios reales y reutilizable para el bloque 3. Costo: un módulo
  y un archivo de test nuevos.
- **B. Inline en `index.js`.** Menos archivos, pero sin tests y mezcla arranque con lógica.
- **C. Script `prestart` de npm.** Corre en otro proceso, duplica la carga de
  `config.js` y es más difícil de testear.

## Diseño

### `utils/deps.js`

- `commandAvailable(cmd, { args, spawn, timeoutMs })`: corre
  `spawn(cmd, args, { stdio: 'ignore', timeout, windowsHide: true })` y devuelve
  `true` si no hay `error` (o si el error es `ETIMEDOUT`: el comando existe pero
  tardó). `false` para ENOENT, excepción o `cmd` vacío.
- `dependencyChecks(settings = config)`: arma la lista `{ name, command, args, affects }`.
  Argumentos: `-version` para ffmpeg/ffprobe, `--version` para yt-dlp y python.
  Incluye python solo con TTS habilitado.
- `checkDependencies({ checks, probe, log })`: recorre la lista, imprime un aviso
  por cada faltante y devuelve los faltantes. Formato:
  `[!] Falta yt-dlp en PATH: no funcionan .yt, .youtube, .tiktok, .ss con enlaces ni las descargas.`

Comandos afectados por dependencia:

- `ffmpeg`: stickers de video, montajes y conversiones de audio
  (`.s`, `.ss`, `.mp3`, `.write` animado, `.fotoaudio`, `.audio`, `.tts`, TikTok).
- `ffprobe`: lectura de duración y pistas de audio (`.mp3`, `.ss` con audio, `.tts`).
- `yt-dlp`: `.yt`, `.youtube`, `.tiktok`, `.ss` con enlaces y descargas.
- `python`: `.tts` con edge-tts (si hay `GEMINI_API_KEY`, queda el respaldo Gemini).

### `index.js`

Se llama a `checkDependencies()` junto al log de arranque, antes de `start()`.
Nunca lanza: un error inesperado se registra y el bot sigue.

### Tests (`test/deps.test.mjs`)

- Sonda exitosa → disponible; ENOENT, excepción y `cmd` vacío → faltante;
  ETIMEDOUT → disponible.
- `checkDependencies` imprime un aviso por faltante y ninguno si están todos.
- `dependencyChecks` usa las rutas de `config` y omite/incluye python según TTS.
- El arranque no se cae si `spawn` lanza.

## Criterio de aceptación

Arrancar con una dependencia fuera de PATH muestra su aviso y el bot sigue
funcionando para el resto de comandos. Se verifica con los tests unitarios y,
manual, apuntando temporalmente un path de `config.js` a un comando inexistente.
