# Configuración

PixelBot se configura en dos lugares:

- **`.env`** (en la raíz): claves de API, tokens y accesos. Nunca se sube al repositorio. Se parte de `.env.example`.
- **`config.js`**: el comportamiento del bot (límites, rutas, panel, personalidad, etc.).

## Dónde va cada cosa

| Qué | Dónde |
|-----|-------|
| Claves de IA, búsqueda y panel | `.env` |
| JIDs con permiso y del creador | `.env` |
| Límites, rutas, panel, moderación, estilos | `config.js` |

## Variables de .env

| Variable | ¿Obligatoria? | Para qué |
|----------|----------------|----------|
| `GEMINI_API_KEY` | Sí para la IA | IA principal (`ai.provider`) y respaldo de `.tts`. Sin ella la IA no responde. |
| `GROQ_API_KEY` | Opcional | Respaldo de IA si Gemini falla o se agota. |
| `TAVILY_API_KEY` | Opcional | Búsqueda web de la IA (primera opción). |
| `BRAVE_API_KEY` | Opcional | Búsqueda web de la IA (segunda opción). Sin claves se usa DuckDuckGo como último recurso. |
| `PANEL_TOKEN` | Sí, si usas el panel | Token para abrir `http://127.0.0.1:8787`. |
| `ALLOWED_JIDS` | Opcional | Usuarios con acceso cuando `respondTo = 'list'` (separados por coma, espacio o salto de línea). |
| `ONLY_GROUP_JID` | Opcional | Si se define, los comandos solo funcionan en ese grupo (y todos sus miembros pueden usarlos). |
| `CREATOR_JIDS` | Recomendable | JIDs del creador: trato de creador y herramientas de PC. |
| `CREATOR_NAME` | Opcional | Nombre visible del creador en los prompts de la IA. |
| `OMNIROUTER_BASE_URL` | Opcional | Router OpenAI-compatible en vez de Groq directo. |
| `OMNIROUTE_API_KEY` | Opcional | Clave del router anterior. |
| `OMNIROUTE_MODEL` | Opcional | Modelo del router (por defecto `auto`). |

También se aceptan los nombres `OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEY` y `OMNIROUTE_MODEL`. Los JIDs tienen la forma `573001112233@s.whatsapp.net` (persona) o `1203630...@g.us` (grupo).

## Secciones de config.js

| Sección | Qué controla | Valor por defecto |
|---------|---------------|-------------------|
| `prefix` | Prefijo de comandos | `.` |
| `respondTo` | Quién puede usar el bot: `'owner'`, `'all'` o `'list'` | `'list'` |
| `allowedJids` | Lista de acceso (desde `ALLOWED_JIDS`) | `[]` |
| `onlyGroupJid` | Grupo único donde funcionan los comandos | `''` |
| `owners` | Dueños adicionales del bot | `[]` |
| `moderation` | Límite de expulsiones y duración de confirmaciones de la IA | `maxRemovalsPer10Min: 3`, `confirmTtlMs: 90000` |
| `welcome` | Bienvenida automática: activa, con foto del grupo, reglas y texto con placeholders `{nombre}`, `{grupo}`, `{reglas}`, `{miembros}` | activa |
| `pack` / `author` | Pack y autor de los stickers generados | `PixelBot✨✨` / `Stickers` |
| `sticker` | Tipo, tamaño máximo, duración, FPS y calidad de los stickers | `crop`, 1 MB, 10 s, 15 fps, 80 |
| `soundSticker.loopTrim` | Recorta bucles en `.ss` conservando el audio | `true` |
| `channel` | Etiqueta "Ver canal" y copia de los stickers generados al canal (JID y nombre en `.env`) | apagado |
| `write` | Fuente, emoji, máximo de caracteres y ajustes del sticker animado de `.write` | Arial en Windows; Noto Sans incluida como reserva |
| `tiktok.fallbackApi` | API de respaldo para TikTok | `tikwm.com` |
| `tts` | Voz, ritmo, volumen, tono, duración máxima y respaldo Gemini TTS | `es-MX-JorgeNeural` |
| `concurrency` | Trabajos pesados y ligeros simultáneos en todo el bot | 3 / 4 |
| `ai` | Proveedor, modelo, prompt base, aprendizaje de estilo, memoria y límites | Gemini `gemini-2.5-flash` |
| `paths` | Raíz, sesión, temporales, stickers, base de datos, respaldos y logs | relativas al proyecto |
| `database` | SQLite: respaldo al iniciar y cuántos conservar | `backupOnStart: true`, 7 |
| `search` | Búsqueda web de la IA: proveedor, resultados, caché y timeout | `auto`, 5 resultados |
| `polls` | Encuestas nativas: máximo de opciones y duración | 12 opciones, 24 h |
| `stats` | Estadísticas del grupo (y si se comparten con la IA) | activas |
| `security` | Límites de tasa por comando y hosts de descarga permitidos | descarga 3/min, ligero 10/min, IA 20/min |
| `panel` | Panel web local: host, puerto, token y si abre el navegador | `127.0.0.1:8787`, `PANEL_TOKEN`, solo Windows |
| `watchdog` | Latido y umbral de cuelgue | 30 s / 120 s |
| `ffmpegPath` / `ffprobePath` / `ytDlpPath` | Ejecutables externos (por defecto en el `PATH`) | `ffmpeg`, `ffprobe`, `yt-dlp` |
| `ytDlpArgs` | Argumentos extra para yt-dlp | `[]` |
| `logLevel` | Nivel de logs (`warn` por defecto) | `warn` |

## Canal de stickers

Los stickers recién generados (`.s`, `.ss`, `.write`, `.tiktok`) se pueden etiquetar con "Ver canal" y publicar también en un canal de WhatsApp. El bot debe ser administrador del canal. `.qr`, `.img` y `.get` no se copian.

El canal real no vive en `config.js`: se configura en `.env` para no versionarlo.

| Variable | Contenido |
|----------|-----------|
| `CHANNEL_ENABLED` | `true` para activar la etiqueta y la copia |
| `CHANNEL_JID` | JID del canal (`1203...@newsletter`) |
| `CHANNEL_NAME` | Nombre visible en la etiqueta "Ver canal" |

Para obtener el JID y el nombre desde el código de invitación del canal (con el bot detenido):

```powershell
node scripts/channel-info.mjs 0029... --write-env
```

`--write-env` guarda `CHANNEL_ENABLED`, `CHANNEL_JID` y `CHANNEL_NAME` en `.env`. Los interruptores globales siguen en `config.js`:

```js
channel: {
  tagStickers: true,    // etiqueta "Reenviado" + canal en las respuestas
  mirrorStickers: true, // copia del sticker nuevo en el canal
  tagAll: true,         // interruptor general de la etiqueta (panel)
},
```

En el panel web (pestaña **IA y Herramientas**, tarjeta **Canal de WhatsApp**) hay un interruptor general, **Etiquetar todas las respuestas ("Reenviado" + canal)**, activado por defecto. Debajo se puede configurar por separado, para cada comando del bot (`.s`, `.ss`, `.write`, `.tiktok`, `.mp3`, `.tts`, etc.), si sus respuestas llevan la etiqueta "Reenviado" y si se copian al canal. Esa configuración se guarda en SQLite y se aplica en caliente.

Por defecto todos los comandos llevan la etiqueta del canal ("Reenviado" + nombre del canal), pero solo los comandos de stickers (`.s`, `.ss`, `.write`, `.tiktok`) se copian al canal. Las respuestas de los demás comandos (`.mp3`, `.tts`, etc.) se etiquetan para promocionar el canal sin publicarse en él, salvo que se active "Copiar al canal" para ese comando en el panel. El interruptor general apaga la etiqueta en todas las respuestas sin tocar la copia al canal.

La copia al canal es best-effort: si falla, el usuario igual recibe su respuesta y el error queda en el log. Los stickers con sonido (`.ss`, `.tiktok`) se copian al canal completos, con su audio.


## Rutas y datos

| Ruta | Contenido |
|------|-----------|
| `auth/` | Sesión de WhatsApp (credenciales). Nunca se sube. |
| `data/` | Base SQLite, stickers guardados, temporales y estado de grupos. |
| `data/tmp` | Espacio de trabajo de los trabajos de media. |
| `data/stickers` | Stickers guardados con `.save`. |
| `logs/` | Registros del bot. |
| `%LOCALAPPDATA%\pixelbot\backups` | Respaldos automáticos (fuera del proyecto porque incluyen `auth/`, `.env` y la base de datos). |

## Panel web y seguridad

- El panel escucha solo en `127.0.0.1:8787` y exige `PANEL_TOKEN`.
- `panel.allowSend`, `panel.allowCommands` y `panel.allowPause` habilitan enviar mensajes, ejecutar comandos y pausar desde el panel.
- Los límites de `security.rateLimit` aplican por comando y por ventana de tiempo.
- `security.allowedDownloadHosts` limita los enlaces que `.dl` y compañía aceptan.
- Las herramientas de PC de la IA (`ai.pcTools`) solo funcionan para el creador, dentro del proyecto, piden confirmación y bloquean `auth/`, `.env`, `data/` y `node_modules`.

## Nunca subas al repositorio

`.env`, `pixelbot.env`, `env.txt`, `auth/`, `auth.bak*/` y `data/` están en `.gitignore` por algo: contienen credenciales y datos de la sesión. Si un respaldo o un commit los incluye, cambia las claves y vuelve a vincular WhatsApp.

Todo el resto de valores y sus defaults está en `config.js`.
