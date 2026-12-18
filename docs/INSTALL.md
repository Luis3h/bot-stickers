# Instalación en Windows

PixelBot corre con Node.js y se maneja desde PowerShell o la terminal del sistema. Esta guía deja el bot funcionando y conectado a tu WhatsApp.

## Requisitos

| Herramienta | ¿Obligatoria? | Para qué | Cómo comprobar |
|-------------|---------------|----------|----------------|
| [Node.js](https://nodejs.org) 20.12 o superior (incluye npm) | Sí | Ejecutar el bot. | `node -v` y `npm -v` |
| [FFmpeg](https://ffmpeg.org/download.html) y ffprobe | Para media | Stickers, audio y videos. | `ffmpeg -version` |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) | Para descargas | `.youtube`, `.yt`, `.tiktok`, `.dl`. | `yt-dlp --version` |
| Python 3 + `edge-tts` | Opcional | `.tts` (sin esto solo queda el respaldo de Gemini). | `edge-tts --list-voices` |
| [Git](https://git-scm.com/download/win) | Opcional | Clonar y actualizar el proyecto. | `git --version` |
| Cuenta de WhatsApp | Sí | Vincular el bot. | — |

## Instalación automática

Doble clic en `scripts\install-windows.bat` (o ejecútalo desde la terminal). El instalador:

1. Comprueba Node, npm, Git, FFmpeg, ffprobe, yt-dlp y Python.
2. Si falta algo, te dice qué comandos dejarán de funcionar y te ofrece instalarlo con `winget` (siempre preguntando).
3. Corre `npm install`.
4. Crea `.env` desde `.env.example` si no existe (nunca sobrescribe el tuyo).
5. Te pregunta si quieres arrancar el bot.

Si solo quieres comprobar el entorno sin instalar nada:

```powershell
scripts\install-windows.bat --check
```

## Instalación manual

### 1. Node.js

```powershell
winget install OpenJS.NodeJS.LTS
```

O descarga el instalador LTS desde <https://nodejs.org>. Cierra y abre la terminal y comprueba:

```powershell
node -v
npm -v
```

Debe decir 20.12 o superior.

### 2. FFmpeg y ffprobe

```powershell
winget install Gyan.FFmpeg
```

O descarga una build de <https://ffmpeg.org/download.html> y agrega su carpeta `bin` al `PATH` (en Windows suele ser `C:\ffmpeg\bin`). Comprueba con `ffmpeg -version`.

### 3. yt-dlp

```powershell
winget install yt-dlp.yt-dlp
```

O sigue las instrucciones de <https://github.com/yt-dlp/yt-dlp#installation>. Comprueba con `yt-dlp --version`.

### 4. Git (opcional)

```powershell
winget install Git.Git
```

### 5. Python y edge-tts (opcional, para `.tts`)

Instala Python desde <https://www.python.org/downloads/> y luego:

```powershell
pip install edge-tts
```

### 6. Descargar el proyecto

Con Git:

```powershell
git clone https://github.com/Luis3h/bot-stickers.git
cd bot-stickers
```

Sin Git: descarga el ZIP desde GitHub y descomprímelo.

### 7. Instalar dependencias

```powershell
npm install
```

El `postinstall` parchea Baileys automáticamente; no edites `node_modules` a mano. Los scripts disponibles (`start`, `test`, `backup`, `watchdog`, etc.) están en `package.json`.

### 8. Configurar el .env

```powershell
Copy-Item .env.example .env
```

Abre `.env` y completa al menos `GEMINI_API_KEY`. Las demás claves son opcionales o dependen de lo que uses (panel, búsqueda, permisos): mira [CONFIGURATION.md](CONFIGURATION.md).

### 9. Arrancar

```powershell
npm start
```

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

## Conectar WhatsApp

1. Con `npm start` corriendo, la terminal muestra un QR y lo guarda también en `qr.png` (en la raíz del proyecto).
2. En el teléfono: **WhatsApp > Dispositivos vinculados > Vincular dispositivo**.
3. Escanea el QR de la terminal (o abre `qr.png`).
4. Cuando la sesión quede vinculada, el QR desaparece y el bot queda en línea. La sesión se guarda en `auth/`.

## Primeros comandos

- `.help` — la lista completa dentro de WhatsApp.
- `.s` con una foto adjunta — tu primer sticker.
- `@pixelbot hola` — prueba la IA.

Todos los comandos están en [COMMANDS.md](COMMANDS.md).

## Actualizar el bot

```powershell
# detén el bot con Ctrl+C
git pull
npm install
npm start
```

Si actualizaste Baileys, `npm install` vuelve a aplicar el parche.

## Opcional: panel y watchdog

- **Panel web:** con el bot corriendo, abre `http://127.0.0.1:8787` usando el `PANEL_TOKEN` de tu `.env`.
- **Watchdog:** `npm run watchdog` vigila que el bot no se cuelgue; `npm run install-task` lo registra como tarea programada de Windows.
  - **Linux/Termux:** `npm run watchdog:portable` (o `bash scripts/watchdog.sh`). El `.ps1` es solo para Windows.
  - **pm2:** `pm2 start ecosystem.config.cjs` (pm2 vigila al watchdog y el watchdog al bot).
  - **systemd:** copia `scripts/systemd/bot-stickers.service` a `/etc/systemd/system/`, ajusta usuario y rutas, y ejecuta `sudo systemctl enable --now bot-stickers`.
  - En Termux, arranca el watchdog desde `~/.bashrc` o con `termux-services` para que sobreviva al cierre de la sesión.
- **Respaldos:** `npm run backup` guarda la base de datos, `auth/` y `.env` en `%LOCALAPPDATA%\pixelbot\backups`.

## ¿Algo no funciona?

Mira [TROUBLESHOOTING.md](TROUBLESHOOTING.md): QR que no aparece, desconexiones, FFmpeg, TikTok, IA, `.tts`, SQLite, panel, PowerShell y logs.
