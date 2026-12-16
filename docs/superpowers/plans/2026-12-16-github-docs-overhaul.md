# Plan de implementación: documentación profesional de PixelBot en GitHub

> **Para quien ejecute esto:** REQUIRED SUB-SKILL: usa `subagent-driven-development` o `executing-plans` para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para llevar el progreso.

**Objetivo:** que alguien que nunca vio el código pueda entender qué es PixelBot, instalarlo en Windows y usarlo, siguiendo el README y las guías de `docs/`.

**Arquitectura:** el README queda como portada corta y visual; las guías largas viven en `docs/INSTALL.md`, `docs/COMMANDS.md`, `docs/TROUBLESHOOTING.md` y `docs/CONFIGURATION.md`; un `scripts/install-windows.bat` automatiza las comprobaciones del entorno con modo `--check`; las capturas reales viven en `assets/capturas/`.

**Stack:** Markdown (GitHub-flavored), PowerShell y batch para el instalador, Node.js >= 20.12 como único requisito duro del bot.

**Spec:** `docs/superpowers/specs/2026-12-16-github-docs-overhaul-design.md`

## Restricciones globales

- Plataforma objetivo: Windows. Los .bat se escriben en ASCII (sin acentos) para que `cmd` no muestre mojibake.
- Node.js >= 20.12.0 es el único requisito duro del bot; FFmpeg/ffprobe/yt-dlp solo afectan a comandos de media.
- Texto visible, comentarios y docs en español; identificadores en inglés.
- UTF-8 sin mojibake: `node --test test/encoding.test.mjs` debe pasar.
- No se toca código del bot, ni `auth/`, ni `.env`, ni `pixelbot.env`, ni `data/`, ni `node_modules`.
- No se sube la versión de `package.json` (son cambios de docs y tooling).
- No documentar comandos u opciones que no existan: la fuente de verdad es `commands/`, `config.js` y `.env.example`.
- Nombre del producto en los docs: **PixelBot**; el repositorio sigue siendo `bot-stickers`.
- Cada tarea termina en su propio commit, solo con los archivos que esa tarea toca.

## Enfoque de revisión

- Alguien sin FFmpeg/yt-dlp: el instalador debe avisar qué comandos dejarán de funcionar y no abortar la instalación (solo Node es fatal).
- Herramientas instaladas en rutas con espacios o fuera del `PATH` estándar: todas las rutas del .bat van entre comillas y cada comprobación falla con mensaje, no con éxito aparente.
- Node instalado pero viejo (< 20.12): debe distinguirse de "no instalado" y abortar.
- Enlaces e imágenes relativos rotos entre README, `docs/` y `assets/capturas/`.
- `.env` existente: el instalador nunca debe sobrescribirlo.
- Texto español editado: mojibake o acentos rotos (lo detecta el test de encoding).

---

### Tarea 1: Capturas reales

**Archivos:**
- Modificar (renombrar): `assets/capturas/Captura de pantalla 2026-12-16 154026.png` → `help-menu.png`
- Modificar (renombrar): `assets/capturas/Captura de pantalla 2026-12-16 154106.png` → `ia-respuesta.png`
- Modificar (renombrar): `assets/capturas/Captura de pantalla 2026-12-16 154123.png` → `ia-bienvenida.png`
- Modificar (renombrar): `assets/capturas/Captura de pantalla 2026-12-16 154139.png` → `bienvenida-grupo.png`
- Crear: `assets/capturas/ss-tiktok.png` (copia de `C:\Users\luis3\AppData\Local\Temp\Screenshot_20261216-154149.png`)

**Interfaces:**
- Produce: los cinco archivos PNG que el README y `docs/COMMANDS.md` referencian por nombre.

- [ ] **Paso 1: Comprobar que los originales existen**

```powershell
Get-ChildItem assets\capturas | Select-Object Name, Length
Test-Path "$env:TEMP\Screenshot_20261216-154149.png"
```
Esperado: las cuatro capturas de escritorio listadas y `True` para la del celular.

- [ ] **Paso 2: Renombrar las cuatro capturas**

```powershell
$map = @{
  'Captura de pantalla 2026-12-16 154026.png' = 'help-menu.png'
  'Captura de pantalla 2026-12-16 154106.png' = 'ia-respuesta.png'
  'Captura de pantalla 2026-12-16 154123.png' = 'ia-bienvenida.png'
  'Captura de pantalla 2026-12-16 154139.png' = 'bienvenida-grupo.png'
}
foreach ($old in $map.Keys) { Move-Item -LiteralPath (Join-Path 'assets\capturas' $old) -Destination (Join-Path 'assets\capturas' $map[$old]) }
```

- [ ] **Paso 3: Copiar la captura del celular**

```powershell
Copy-Item -LiteralPath "$env:TEMP\Screenshot_20261216-154149.png" -Destination 'assets\capturas\ss-tiktok.png'
```

- [ ] **Paso 4: Verificar**

`Get-ChildItem assets\capturas | Select-Object Name`
Esperado: `bienvenida-grupo.png`, `help-menu.png`, `ia-bienvenida.png`, `ia-respuesta.png`, `ss-tiktok.png`.

- [ ] **Paso 5: Commit**

```bash
git add assets/capturas
git commit -m "docs: capturas reales del bot"
```

---

### Tarea 2: `docs/COMMANDS.md`

**Archivos:**
- Crear: `docs/COMMANDS.md`

**Interfaces:**
- Consume: las tablas de comandos del `README.md` actual y los `name`/`usage`/`description` de `commands/*.js`.
- Produce: secciones H2 `Stickers y edición`, `Stickers guardados`, `Audio y voz`, `Descargas`, `Administración y moderación`, `Utilidades del grupo`, `IA y control`, `Estilos de .qr`, `Estilos de .write`; el README (tarea 7) enlaza a este archivo.

- [ ] **Paso 1: Leer las fuentes**

Leer el `README.md` actual (sección Comandos), `commands/ia.js` y `docs/ss.md`. Para cada comando, el nombre real está en `commands/*.js` (`name`, `aliases`, `description`).

- [ ] **Paso 2: Escribir `docs/COMMANDS.md`**

Estructura:
- Intro: prefijo `.`, que `@pixelbot` despierta a la IA, que `.help` muestra la lista dentro de WhatsApp, que los alias valen igual, y qué comandos son solo del creador o de admins.
- Una sección H2 por categoría con tabla `| Comando | Qué hace | Ejemplo |`. Los ejemplos son invocaciones realistas (`.ss https://vt.tiktok.com/...`, `.traducir en hola`, `.qr neon Hola`).
- `.ss` enlaza a `ss.md` para rangos y modo completo.
- Se conservan el showcase de `.qr` (`assets/qr-styles-showcase.png`) y la tabla de estilos de `.write` con las imágenes de `assets/write-styles/`.
- `.ia` se documenta junto a `@pixelbot` en la sección de IA.

- [ ] **Paso 3: Verificar cobertura de comandos**

```powershell
$names = Select-String -Path commands/*.js -Pattern "^\s*name:\s*'([^']+)'" | ForEach-Object { $_.Matches[0].Groups[1].Value.ToLower() } | Sort-Object -Unique
$doc = Get-Content docs/COMMANDS.md -Raw
$missing = $names | Where-Object { $doc -notmatch [regex]::Escape(".$_") }
if ($missing) { "FALTAN: $($missing -join ', ')"; exit 1 } else { "OK: $($names.Count) comandos cubiertos" }
```
Esperado: `OK: 38 comandos cubiertos`.

- [ ] **Paso 4: Verificar que los docs no tengan mojibake**

```powershell
$bad = Select-String -Path README.md, docs/*.md -Pattern '[\u00C3\u00C2\uFFFD]'
if ($bad) { $bad; exit 1 } else { 'OK: sin mojibake' }
```
(`test/encoding.test.mjs` no cubre README ni docs/; corre en `npm test` para el código.)

- [ ] **Paso 5: Commit**

```bash
git add docs/COMMANDS.md
git commit -m "docs: catálogo completo de comandos"
```

---

### Tarea 3: `docs/CONFIGURATION.md`

**Archivos:**
- Crear: `docs/CONFIGURATION.md`

**Interfaces:**
- Consume: `config.js` y `.env.example`.
- Produce: H2 `Dónde va cada cosa`, `Variables de .env`, `Secciones de config.js`, `Rutas y datos`, `Panel web y seguridad`; el README enlaza a este archivo.

- [ ] **Paso 1: Leer `config.js` y `.env.example`**

- [ ] **Paso 2: Escribir `docs/CONFIGURATION.md`**

- Regla inicial: secretos y accesos en `.env`; el resto de ajustes en `config.js`.
- Tabla de `.env`: nombre, ¿obligatoria?, para qué. `GEMINI_API_KEY` es la IA principal (con respaldo Groq si hay `GROQ_API_KEY`); `PANEL_TOKEN` solo si se usa el panel; `TAVILY_API_KEY`/`BRAVE_API_KEY` opcionales para búsqueda; `ALLOWED_JIDS`, `ONLY_GROUP_JID`, `CREATOR_JIDS`, `CREATOR_NAME` para permisos; `OMNIROUTER_*` opcionales.
- Recorrido de `config.js`: `respondTo`, `allowedJids`, `onlyGroupJid`, `moderation`, `welcome`, `pack`/`author`, `sticker`, `soundSticker`, `write`, `tiktok`, `tts`, `concurrency`, `ai`, `paths`, `database`, `search`, `polls`, `stats`, `security`, `panel`, `watchdog`, `ffmpegPath`/`ffprobePath`/`ytDlpPath`, `logLevel`.
- Rutas: `auth/`, `data/`, `logs/`, y respaldos en `%LOCALAPPDATA%\pixelbot\backups` (fuera del proyecto porque incluyen credenciales).
- Advertencia: nunca subir `.env`, `auth/` ni `data/`.

- [ ] **Paso 3: Verificar que no falte ninguna variable**

```powershell
$keys = Select-String -Path .env.example -Pattern '^([A-Z][A-Z0-9_]*)=' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique
$doc = Get-Content docs/CONFIGURATION.md -Raw
$missing = $keys | Where-Object { $doc -notmatch [regex]::Escape($_) }
if ($missing) { "FALTAN: $($missing -join ', ')"; exit 1 } else { "OK: $($keys.Count) variables cubiertas" }
```

- [ ] **Paso 4: Verificar que el doc no tenga mojibake**

```powershell
$bad = Select-String -Path docs/CONFIGURATION.md -Pattern '[\u00C3\u00C2\uFFFD]'
if ($bad) { $bad; exit 1 } else { 'OK: sin mojibake' }
```

- [ ] **Paso 5: Commit**

```bash
git add docs/CONFIGURATION.md
git commit -m "docs: guía de configuración"
```

---

### Tarea 4: `docs/TROUBLESHOOTING.md`

**Archivos:**
- Crear: `docs/TROUBLESHOOTING.md`

**Interfaces:**
- Consume: `index.js` (QR en terminal y `qr.png`), `config.js` (rutas, panel 8787), `package.json`.
- Produce: H2 por problema, cada uno con `Síntoma`, `Causa probable`, `Solución`, `Cómo verificar`.

- [ ] **Paso 1: Confirmar los datos técnicos**

`qr.png` se guarda en la raíz (`index.js`), el panel escucha en `127.0.0.1:8787`, los logs van a `logs/`, `edge-tts` se instala con `pip install edge-tts`, `better-sqlite3` es dependencia nativa.

- [ ] **Paso 2: Escribir `docs/TROUBLESHOOTING.md`**

Secciones: no aparece el QR; WhatsApp se desconecta o pide vincular otra vez (respaldar `auth/` antes de tocarla, nunca borrarla a ciegas); `ffmpeg`/`ffprobe` no encontrado; yt-dlp falla o TikTok no descarga; error al generar stickers; la IA no responde; `.tts` no funciona; `better-sqlite3` no compila; el panel no abre o pide token; PowerShell bloquea los scripts (`ExecutionPolicy`); dónde ver los logs.

- [ ] **Paso 3: Verificar estructura**

```powershell
$h2 = Select-String -Path docs/TROUBLESHOOTING.md -Pattern '^## '
$sec = Select-String -Path docs/TROUBLESHOOTING.md -Pattern '^\*\*(Síntoma|Causa probable|Solución|Cómo verificar)'
"$($h2.Count) secciones, $($sec.Count) subsecciones"
```
Esperado: 11 secciones y 44 subsecciones.

- [ ] **Paso 4: Verificar que el doc no tenga mojibake**

```powershell
$bad = Select-String -Path docs/TROUBLESHOOTING.md -Pattern '[\u00C3\u00C2\uFFFD]'
if ($bad) { $bad; exit 1 } else { 'OK: sin mojibake' }
```

- [ ] **Paso 5: Commit**

```bash
git add docs/TROUBLESHOOTING.md
git commit -m "docs: solución de problemas"
```

---

### Tarea 5: Instalador `scripts/install-windows.bat`

**Archivos:**
- Crear: `scripts/install-windows.bat`

**Interfaces:**
- Produce: `scripts\install-windows.bat` (doble clic) y `scripts\install-windows.bat --check` (solo comprueba, no instala). Código de salida `0` si Node/npm están bien, `1` si falta algo fatal. La tarea 6 lo documenta.

- [ ] **Paso 1: Escribir el script**

Reglas del script:
- `@echo off`, `setlocal EnableExtensions EnableDelayedExpansion`, `title`, `cd /d "%~dp0.."`.
- `--check` desactiva instalación, preguntas y arranque.
- `where node` y `where npm`: si faltan, mensaje con `winget install OpenJS.NodeJS.LTS` y fatal.
- Versión de Node: quitar la `v` y comparar major/minor contra 20.12:

```bat
for /f "tokens=1,2 delims=." %%a in ("!NODE_VERSION:v=!") do (
  set "NODE_MAJOR=%%a"
  set "NODE_MINOR=%%b"
)
if !NODE_MAJOR! LSS 20 set "FATAL=1"
if !NODE_MAJOR! EQU 20 if !NODE_MINOR! LSS 12 set "FATAL=1"
if "!FATAL!"=="1" echo [X] Node.js !NODE_VERSION! es menor que 20.12. Actualiza con: winget install OpenJS.NodeJS.LTS
```

- `git` opcional (aviso silencioso). `python` opcional (solo nota de `.tts`).
- `ffmpeg`, `ffprobe`, `yt-dlp`: si falta alguno, avisar exactamente qué comandos dejarán de funcionar; en modo interactivo preguntar `[S/N]` si seguir; nunca abortar por esto.
- Para cada herramienta faltante, en modo interactivo ofrecer `winget install` con confirmación `[S/N]` (IDs: `Gyan.FFmpeg`, `yt-dlp.yt-dlp`). Si `winget` no existe, solo mostrar el enlace oficial.
- `npm install` mostrando toda la salida; errorlevel != 0 → fatal.
- Si no existe `.env`: `copy /Y .env.example .env` y avisar que complete `GEMINI_API_KEY`. Si existe: no tocarlo, solo avisar.
- Al final: resumen (OK / avisos / errores), en modo normal preguntar si arrancar `npm start`, y `pause` salvo en `--check`.
- `exit /b !FATAL!`.

- [ ] **Paso 2: Normalizar a CRLF y ASCII**

```powershell
$p = 'scripts/install-windows.bat'
$t = [IO.File]::ReadAllText($p) -replace "`r?`n", "`r`n"
[IO.File]::WriteAllText($p, $t, [Text.Encoding]::ASCII)
```

- [ ] **Paso 3: Prueba con el entorno real**

```powershell
cmd /c "scripts\install-windows.bat --check"
"EXIT=$LASTEXITCODE"
```
Esperado: Node/npm OK, aviso si falta algo opcional, `EXIT=0`.

- [ ] **Paso 4: Prueba sin Node (PATH restringido)**

```powershell
cmd /c "set PATH=%SystemRoot%\system32&& scripts\install-windows.bat --check"
"EXIT=$LASTEXITCODE"
```
Esperado: mensaje de Node faltante con el comando de winget y `EXIT=1`.

- [ ] **Paso 5: Prueba con Node viejo simulado**

```powershell
$fake = Join-Path $env:TEMP 'fake-node'; New-Item -ItemType Directory -Force $fake | Out-Null
Set-Content "$fake\node.cmd" '@echo v18.0.0'
$realNode = Split-Path (Get-Command node).Source   # normalmente "C:\Program Files\nodejs" (con espacios)
cmd /c "set PATH=$fake;$realNode;%SystemRoot%\system32&& scripts\install-windows.bat --check"
"EXIT=$LASTEXITCODE"
Remove-Item -Recurse -Force $fake
```
Esperado: mensaje de versión menor a 20.12 y `EXIT=1` (también prueba que las rutas con espacios funcionan).

- [ ] **Paso 6: Prueba con FFmpeg ausente (solo aviso)**

```powershell
$realNode = Split-Path (Get-Command node).Source
cmd /c "set PATH=$realNode;%SystemRoot%\system32&& scripts\install-windows.bat --check"
"EXIT=$LASTEXITCODE"
```
Esperado: avisos de FFmpeg/ffprobe/yt-dlp y `EXIT=0` (no aborta).

- [ ] **Paso 7: Verificar que no toca `.env`**

```powershell
$before = (Get-FileHash .env).Hash
cmd /c "scripts\install-windows.bat --check" | Out-Null
$after = (Get-FileHash .env).Hash
if ($before -eq $after) { 'OK: .env intacto' } else { 'ERROR: .env cambió'; exit 1 }
```

- [ ] **Paso 8: Commit**

```bash
git add scripts/install-windows.bat
git commit -m "feat: instalador para Windows con comprobaciones"
```

---

### Tarea 6: `docs/INSTALL.md`

**Archivos:**
- Crear: `docs/INSTALL.md`

**Interfaces:**
- Consume: `scripts/install-windows.bat` (tarea 5), `.env.example`, `qr.png` (generado al arrancar), `package.json`.
- Produce: H2 `Requisitos`, `Instalación automática`, `Instalación manual`, `Conectar WhatsApp`, `Primeros comandos`, `Actualizar`, `Opcional: panel y watchdog`; el README enlaza a este archivo.

- [ ] **Paso 1: Verificar los IDs de winget (si winget existe)**

```powershell
winget search --id OpenJS.NodeJS.LTS
winget search --id Gyan.FFmpeg
winget search --id yt-dlp.yt-dlp
winget search --id Git.Git
```
Si `winget` no está disponible o un ID no existe, la guía usa el enlace oficial de descarga de esa herramienta, no un comando inventado.

- [ ] **Paso 2: Escribir `docs/INSTALL.md`**

- Tabla de requisitos: Node >= 20.12 (obligatorio), npm (viene con Node), FFmpeg y ffprobe (media), yt-dlp (descargas), Python + `edge-tts` (opcional, `.tts`), cuenta de WhatsApp, Git (opcional si descargas ZIP).
- Instalación automática: doble clic en `scripts\install-windows.bat`, qué comprueba y qué pregunta.
- Instalación manual numerada: instalar herramientas (winget o enlace oficial), verificar con `node -v`, `ffmpeg -version`, `yt-dlp --version`; descargar el repo (`git clone https://github.com/Luis3h/bot-stickers.git` o ZIP); `npm install` (explica el `postinstall` que parchea Baileys); copiar `.env.example` a `.env` y completar `GEMINI_API_KEY`.
- Conectar WhatsApp: `npm start`, escanear el QR de la terminal o `qr.png` desde WhatsApp > Dispositivos vinculados > Vincular dispositivo.
- Primeros comandos: `.help`, `.s` con una foto.
- Actualizar: detener, `git pull`, `npm install`, `npm start`.
- Opcional: panel `http://127.0.0.1:8787` (con `PANEL_TOKEN`), `npm run watchdog`, `npm run install-task`, respaldos con `npm run backup`.
- Enlaces a `TROUBLESHOOTING.md` y `CONFIGURATION.md`.

- [ ] **Paso 3: Verificar que los archivos citados existen**

```powershell
$doc = Get-Content docs/INSTALL.md -Raw
@('.env.example','scripts/install-windows.bat','package.json') | Where-Object { -not (Test-Path $_) -or $doc -notmatch [regex]::Escape($_) }
```
Esperado: sin salida.

- [ ] **Paso 4: Verificar que el doc no tenga mojibake**

```powershell
$bad = Select-String -Path docs/INSTALL.md -Pattern '[\u00C3\u00C2\uFFFD]'
if ($bad) { $bad; exit 1 } else { 'OK: sin mojibake' }
```

- [ ] **Paso 5: Commit**

```bash
git add docs/INSTALL.md
git commit -m "docs: guía de instalación en Windows"
```

---

### Tarea 7: README como portada

**Archivos:**
- Modificar: `README.md` (reescritura completa)

**Interfaces:**
- Consume: `docs/INSTALL.md`, `docs/COMMANDS.md`, `docs/TROUBLESHOOTING.md`, `docs/CONFIGURATION.md`, `assets/capturas/*.png`.
- Produce: la portada pública del repositorio.

- [ ] **Paso 1: Escribir el README**

Orden:
1. `# PixelBot` + una línea de qué es y para qué.
2. Insignias estáticas de shields.io: Node ≥ 20.12, Baileys 7.0.2, Windows, licencia propietaria, versión 3.10.0.
3. Índice.
4. `¿Qué es PixelBot?` (3-4 líneas: bot personal de WhatsApp para stickers, descargas, audio e IA en grupos).
5. `Capturas`: tabla con `assets/capturas/help-menu.png`, `ia-respuesta.png`, `ia-bienvenida.png`, `bienvenida-grupo.png`, `ss-tiktok.png` usando `<img src="..." width="...">`.
6. `Funciones`: tabla corta por categoría enlazando a `docs/COMMANDS.md`.
7. `Instalación rápida`: 6 pasos (Node, repo, `npm install`, `.env`, `npm start`, QR) y enlace a `docs/INSTALL.md`.
8. `¿Problemas?`: 3-4 filas (no sale el QR, no descarga TikTok, la IA no responde) → `docs/TROUBLESHOOTING.md`.
9. `Configuración` → `docs/CONFIGURATION.md`.
10. `Estructura del proyecto`: árbol corto (`commands/`, `utils/`, `web/`, `scripts/`, `test/`, `docs/`).
11. `Créditos y contribuciones` y `Licencia` (propietaria, ver `LICENSE`).

No se repiten las tablas completas de comandos: viven en `docs/COMMANDS.md`.

- [ ] **Paso 2: Verificar enlaces e imágenes**

```powershell
$bad = @()
Get-ChildItem README.md, docs/*.md | ForEach-Object {
  $file = $_
  $dir = $file.DirectoryName; $text = Get-Content $file.FullName -Raw
  [regex]::Matches($text, '\]\((?!https?://|#)([^)#]+)|src="(?!https?://|data:)([^"]+)"') | ForEach-Object {
    $rel = if ($_.Groups[1].Value) { $_.Groups[1].Value } else { $_.Groups[2].Value }
    if (-not (Test-Path (Join-Path $dir $rel))) { $bad += "$rel ($($file.Name))" }
  }
}
if ($bad) { $bad; exit 1 } else { 'OK: enlaces y recursos locales existen' }
```
Esperado: `OK: enlaces y recursos locales existen`.

- [ ] **Paso 3: Verificar que el README no tenga mojibake**

```powershell
$bad = Select-String -Path README.md -Pattern '[\u00C3\u00C2\uFFFD]'
if ($bad) { $bad; exit 1 } else { 'OK: sin mojibake' }
```

- [ ] **Paso 4: Commit**

```bash
git add README.md
git commit -m "docs: README como portada con capturas e instalación rápida"
```

---

### Tarea 8: Verificación final

**Archivos:** ninguno nuevo; solo arreglos si algo falla.

- [ ] **Paso 1: Suite completa**

`npm test` → esperado: todo PASS.

- [ ] **Paso 2: Cobertura y enlaces**

Repetir los scripts de los pasos de verificación de las tareas 2, 3 y 7. Esperado: `OK` en los tres.

- [ ] **Paso 3: Revisar que no haya cambios prohibidos**

`git status --short` y `git diff --stat 588fea5..HEAD`
Esperado: solo `README.md`, `docs/*.md`, `scripts/install-windows.bat` y las capturas en `assets/capturas/`; nada de `auth/`, `data/`, `.env`, `package.json`.

- [ ] **Paso 4: Leer el README renderizado como texto**

`Get-Content README.md` y comprobar que responde en el primer scroll: qué es, qué hace, qué necesita, cómo se instala, cómo se conecta y qué hacer si falla.

- [ ] **Paso 5: Commit final si hubo arreglos**

```bash
git add -A
git commit -m "docs: ajustes de la revisión final"
```
