# Diseño: portabilidad Linux/Termux

Fecha: 2026-12-18

## Intención

Que el bot arranque y funcione en Linux y Termux (Android) sin depender de
rutas de Windows. Hoy `config.js` apunta la fuente de `.write` a
`C:\Windows\Fonts\arial.ttf` y la de emojis a `seguiemj.ttf`: fuera de Windows
esas rutas no existen y `.write` falla al leer la fuente. Además el panel pide
abrir el navegador aunque la plataforma no sea Windows.

Este bloque implementa el código y las pruebas automatizadas. La prueba manual
en un dispositivo Android físico queda pendiente.

## Alcance

Dentro:

- `utils/platform.js`: detección de plataforma y resolución de fuentes.
- `config.js`: usa esa detección para `write.fontFile`, `write.emojiFontFile`
  y `panel.openBrowser`.
- `web/server.js` e `index.js`: respetar la decisión del navegador.
- `scripts/install-termux.sh`: instalador para Termux.
- `assets/fonts/NotoSans-Regular.ttf` + su licencia: fuente de reserva.
- Tests unitarios en `test/platform.test.mjs` y `test/termux-install.test.mjs`.
- `docs/INSTALL.md` y `docs/CONFIGURATION.md`: documentar Linux/Termux.

Fuera:

- Probar en un Android físico (manual, pendiente).
- Reemplazar `ariadne`/emojis por fuentes nuevas: solo se resuelven rutas.
- Los bloques 4 y 5 de `docs/MEJORAS-PENDIENTES.md`.

## Restricciones

- Los tests corren en Windows y en el CI de Ubuntu: no deben depender de que
  existan fuentes del sistema ni de un Termux real.
- `config.js` se importa en casi todo el proyecto: la detección debe ser barata
  (`fs.existsSync` sobre una lista corta) y no tocar red ni procesos.
- El fallback debe estar versionado en el repo para que siempre exista.
- No se tocan `auth/`, `data/`, `.env` ni `PLAN.md` (este último tiene cambios
  locales del usuario sin commitear).

## Enfoques considerados

- **A. Módulo `utils/platform.js` (elegido).** La lógica de plataforma y
  fuentes queda aislada, con parámetros inyectables (`platform`, `env`,
  `exists`) para testear sin Android ni fuentes reales. `config.js` y
  `web/server.js` solo la consumen. Costo: dos archivos nuevos (módulo y test).
- **B. Todo inline en `config.js`.** Menos archivos, pero mezcla configuración
  con lógica y obliga a recalcular todo el config para testear cada caso.
- **C. `config.termux.js` / `config.linux.js` separados.** Duplica la
  configuración completa: cada cambio habría que hacerlo en todos los archivos.

## Diseño

### `utils/platform.js`

- `detectPlatform({ platform = process.platform, env = process.env })`
  devuelve `{ name, isWindows, isTermux, isLinux, isMac, isAndroid }`.
  - Termux se detecta por `PREFIX` (ruta que contiene `termux`) o
    `TERMUX_VERSION`; tiene prioridad sobre `linux`.
  - El resto sale de `os.platform()`: `win32` → `windows`, `darwin` → `macos`,
    `android` → `android`, `linux` → `linux`, otro → el valor crudo.
- `resolveWriteFonts({ platformInfo, env, exists, root })` devuelve
  `{ font, fontFile, emojiFont, emojiFontFile }`:
  - Lista de candidatos por plataforma, en orden. Gana la primera ruta que
    exista.
  - Windows: `%WINDIR%\Fonts\arial.ttf` y `seguiemj.ttf` (comportamiento actual).
  - Termux/Android: `/system/fonts/Roboto-Regular.ttf`,
    `$PREFIX/share/fonts/TTF/DejaVuSans.ttf` y
    `$PREFIX/share/fonts/truetype/dejavu/DejaVuSans.ttf`; emoji
    `/system/fonts/NotoColorEmoji.ttf`.
  - Linux: DejaVu, Liberation Sans y Noto Sans en
    `/usr/share/fonts/**`; emoji `NotoColorEmoji.ttf`.
  - macOS: Arial/Helvetica del sistema; emoji `Apple Color Emoji.ttc`.
  - Si no existe ningún candidato, `fontFile` cae en
    `assets/fonts/NotoSans-Regular.ttf` (siempre versionado). Si no hay fuente
    de emojis, `emojiFontFile` queda vacío: `utils/emoji.js` ya lo maneja.
  - `font`/`emojiFont` quedan en Arial/Segoe UI Emoji para Windows y
    `sans-serif`/`Noto Color Emoji` para el resto.
- `shouldOpenPanelBrowser({ platform, env, argv })`: la lógica que hoy vive en
  `web/server.js`, más `platform !== 'win32' → false`. Se exporta para testearla
  sin levantar el panel.

### `config.js`, `index.js` y `web/server.js`

- `config.js` calcula `platform` y `writeFonts` al inicio y los usa en
  `write` y `panel.openBrowser` (`platform.isWindows`).
- `index.js` pasa `openBrowser: config.panel?.openBrowser !== false`.
- `web/server.js` importa `shouldOpenPanelBrowser` desde `utils/platform.js` y
  elimina su copia local. `openPanelBrowser` conserva el guard de `win32`.

### `scripts/install-termux.sh`

Bash para Termux, con `--check` para solo verificar:

1. Comprueba que sea Termux (`PREFIX`) y avisa si no.
2. Verifica Node >= 20.12, npm, ffmpeg/ffprobe, yt-dlp, python y git; indica
   qué comandos del bot se pierden si falta cada uno.
3. Instala lo que falte con `pkg install -y nodejs ffmpeg python git
   build-essential` (sin `--check`) y `python -m pip install -U yt-dlp edge-tts`.
4. Corre `npm install` (el `postinstall` parchea Baileys) y luego
   `node scripts/patch-baileys.mjs` de forma explícita (es idempotente).
5. Crea `.env` desde `.env.example` si no existe (nunca lo sobrescribe).
6. Si es interactivo, ofrece arrancar con `npm start`.

### `assets/fonts/`

`NotoSans-Regular.ttf` (SIL Open Font License 1.1) más `OFL.txt` con la
licencia. Es el fallback universal y también hace que los tests de `.write`
corran en Linux en vez de saltarse por falta de fuente.

## Tests

`test/platform.test.mjs`:

- `detectPlatform`: Windows, Linux, macOS y Termux (por `PREFIX` y por
  `TERMUX_VERSION`); Termux no se marca como Windows.
- `resolveWriteFonts`: elige la primera fuente existente; en Termux nunca
  devuelve una ruta de Windows; sin fuentes del sistema cae en el Noto Sans de
  `assets/`; sin fuente de emojis deja `emojiFontFile` vacío.
- `shouldOpenPanelBrowser`: true solo en Windows con entorno limpio; false en
  Linux/Termux, con `NO_OPEN_PANEL` y bajo contexto de test.
- Integración: `config.write.fontFile` existe en esta máquina y
  `config.panel.openBrowser === (process.platform === 'win32')`.

`test/termux-install.test.mjs`:

- El script existe, tiene shebang de bash y menciona `pkg install`,
  `npm install`, `patch-baileys.mjs`, la copia de `.env.example` y el chequeo de
  versión de Node.
- `bash -n scripts/install-termux.sh` si hay bash disponible (si no, se salta).

## Criterio de aceptación

- `npm test` pasa en Windows y en Ubuntu (CI).
- Con una plataforma simulada Linux/Termux, la configuración no devuelve rutas
  de Windows y usa el fallback incluido.
- El instalador de Termux pasa la revisión de sintaxis y contiene los pasos
  pedidos.
- Pendiente (manual): `npm start` en un Termux real, sin errores por fuente o
  navegador ausente.

## Versión

Cambio de portabilidad con comportamiento nuevo → minor: `3.14.0` → `3.15.0`.
Se aplica solo si se va a publicar; se confirma antes de cualquier push.

## Enmienda de ejecución (2026-12-18)

La fuente de reserva terminó siendo **Lato Regular** (SIL OFL) en lugar de Noto
Sans: opentype.js 2.0.0 no puede medir texto con Noto Sans (falla en una tabla
GSUB no soportada), justo en el escenario sin fuentes del sistema. Lato mide
bien y conserva la licencia OFL. Además, `commands/write.js` incrusta la fuente
resuelta en el SVG (`@font-face`) para que el render use la misma fuente que se
midió, sin depender de las fuentes instaladas en el sistema.
