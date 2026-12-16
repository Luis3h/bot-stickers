# Solución de problemas

Cada caso trae el síntoma, la causa más común, la solución y cómo comprobar que quedó resuelto.

## No aparece el QR o no conecta

**Síntoma:** ejecutas `npm start` y no ves un código QR (o no conecta tras escanearlo).

**Causa probable:** el bot no llegó a arrancar (error antes del QR), ya hay una sesión vinculada en `auth/`, o la terminal no puede dibujar el QR.

**Solución:** mira la salida de `npm start` por si hay un error previo; si ya hay sesión, el bot entra directo y no muestra QR. Si no ves el QR en la terminal, ábrelo desde el archivo `qr.png` que se guarda en la raíz del proyecto.

**Cómo verificar:** `Test-Path qr.png` y abre el archivo; en WhatsApp revisa Dispositivos vinculados.

## WhatsApp se desconecta o pide vincular otra vez

**Síntoma:** el bot deja de responder y el log dice que la conexión se cerró o que la sesión no es válida.

**Causa probable:** sesión cerrada desde el teléfono, otro dispositivo la reemplazó, credenciales corruptas o error de red.

**Solución:** haz un respaldo antes de tocar nada (`npm run backup`), reinicia el bot y, si pide vinculación, escanea el QR nuevo. **Nunca borres `auth/` a ciegas**: ahí vive la sesión y sin respaldo se pierde.

**Cómo verificar:** el bot vuelve a responder a `.help` y en los logs aparece la conexión abierta.

## FFmpeg o ffprobe no encontrado

**Síntoma:** errores al hacer stickers o al convertir audio, con `ffmpeg: not found` o similar.

**Causa probable:** FFmpeg no está instalado o no está en el `PATH` de la terminal.

**Solución:** instálalo (`winget install Gyan.FFmpeg`) o agrega su carpeta al `PATH` (en Windows suele ser `C:\ffmpeg\bin`); si vive en otro lado, ajusta `ffmpegPath`/`ffprobePath` en `config.js`. Reinicia la terminal.

**Cómo verificar:** `ffmpeg -version` y `ffprobe -version` responden en la misma terminal donde corres el bot.

## yt-dlp falla o TikTok no descarga

**Síntoma:** `.youtube`, `.yt`, `.tiktok` o `.dl` devuelven error o se quedan esperando.

**Causa probable:** yt-dlp no está en el `PATH`, está desactualizado, o la plataforma cambió y pide cookies/inicio de sesión.

**Solución:** verifica `yt-dlp --version`, actualiza con `yt-dlp -U` o `pip install -U yt-dlp`, y reintenta. El bot ya reintenta sin cookies cuando YouTube responde "Requested format is not available"; TikTok usa `tiktok.fallbackApi` si el método principal falla.

**Cómo verificar:** `yt-dlp "https://www.youtube.com/watch?v=<id>" -f 18` descarga en la misma terminal.

## Error al generar stickers

**Síntoma:** `.s`, `.ss` o `.write` responden con un error o no envían nada.

**Causa probable:** el medio supera el límite (1 MB, 10 s por defecto), el archivo no es una imagen/video válido, o falta FFmpeg.

**Solución:** prueba con un video más corto o una imagen normal, revisa que el adjunto/citado sea el correcto y confirma FFmpeg. Los límites están en `config.sticker`.

**Cómo verificar:** `.s` con una foto simple funciona y el log no muestra errores de media.

## La IA no responde

**Síntoma:** mencionas `@pixelbot` y no contesta.

**Causa probable:** falta `GEMINI_API_KEY` (y no hay respaldo), se agotó la cuota diaria, el bot está en pausa o el mensaje no menciona el nombre exacto.

**Solución:** revisa la clave en `.env`, espera si es cuota o configura `GROQ_API_KEY` como respaldo, reanuda con `.reanuda`, y menciona `@pixelbot`. Los límites están en `config.ai` (cooldown, cupo diario por usuario).

**Cómo verificar:** en los logs no aparece un error de la API y `@pixelbot hola` responde.

## .tts no funciona

**Síntoma:** `.tts hola` no genera la nota de voz.

**Causa probable:** Python o `edge-tts` no están instalados, o la voz configurada no existe.

**Solución:** instala Python 3 y `pip install edge-tts`; sin esto solo funciona el respaldo de Gemini si configuras `GEMINI_API_KEY`. Revisa `config.tts.voice` y `config.tts.pythonPath`.

**Cómo verificar:** `edge-tts --list-voices` en la misma terminal muestra las voces.

## better-sqlite3 no compila

**Síntoma:** `npm start` o `npm install` falla con errores de `node-gyp` o de compilación de `better-sqlite3`.

**Causa probable:** Node no coincide con el binario precompilado, o faltan herramientas de compilación en Windows.

**Solución:** usa Node >= 20.12 (LTS), prueba `npm rebuild better-sqlite3`; si compila igual, instala Visual Studio Build Tools con "Desarrollo para escritorio con C++" y Python 3.

**Cómo verificar:** `node -e "require('better-sqlite3')"` no lanza error.

## El panel no abre o pide token

**Síntoma:** `http://127.0.0.1:8787` no carga o rechaza el acceso.

**Causa probable:** falta `PANEL_TOKEN` en `.env`, el bot no está corriendo, o el puerto 8787 está ocupado.

**Solución:** define `PANEL_TOKEN`, arranca el bot y abre la URL con el token. Si el puerto está ocupado, cámbialo en `config.panel.port`.

**Cómo verificar:** `Get-NetTCPConnection -LocalPort 8787 -ErrorAction SilentlyContinue` muestra el proceso del bot escuchando.

## PowerShell bloquea los scripts

**Síntoma:** al correr `npm run watchdog` o `npm run install-task` PowerShell dice que la ejecución de scripts está deshabilitada.

**Causa probable:** la política de ejecución no permite scripts `.ps1`.

**Solución:** los scripts de npm ya se ejecutan con `-ExecutionPolicy Bypass`; si ejecutas un `.ps1` a mano, usa `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` o `powershell -ExecutionPolicy Bypass -File ruta.ps1`.

**Cómo verificar:** `Get-ExecutionPolicy -List` muestra la política efectiva y el script corre.

## Dónde ver los logs

**Síntoma:** algo falla y no sabes por qué.

**Causa probable:** el error quedó registrado pero no lo estás mirando.

**Solución:** revisa la carpeta `logs/` y sube el detalle con `logLevel: 'info'` (o `'debug'`) en `config.js`; la consola de `npm start` también muestra los errores.

**Cómo verificar:** `Get-ChildItem logs` lista los archivos y `Get-Content logs\<archivo> -Tail 50` muestra el final.
