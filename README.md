# bot-stickers

Bot personal de stickers para WhatsApp. Un bot flexible y potente que procesa comandos en chats de WhatsApp para generar stickers, videos, texto e interacciones diversas.

## 📦 Version

**3.5.0** - Ver `package.json` para detalles de dependencias.

> **Nota:** El registro detallado de cambios se encuentra en `PLAN.md`, que documenta todas las fases y correcciones implementadas desde el inicio del proyecto.

## 📋 Tabla de Contenidos

1. [Descripción General](#-descripción-general)
2. [Fases y Cambios Recientes](#-fases-y-cambios-recentes)
3. [Instalación](#instalación)
4. [Configuración](#configuración)
5. [Comandos Disponibles](#comandos-disponibles)
6. [Arquitectura](#arquitectura)
7. [Licencia](#licencia)

## 📖 Descripción General

`bot-stickers` es un bot para WhatsApp creado con Node.js y el framework [Baileys](https://github.com/WhiskeySockets/baileys). El bot procesa comandos prefijados con `.` (p.ej. `.s`, `.tts`, `.tiktok`) y ofrece funcionalidades que van desde la generación básica de stickers hasta características avanzadas como:

- Generación de stickers estáticos y animados (con sonido)
- Texto sobre imágenes (.write) e imágenes generadas con IA (.img)
- Integración con TikTok, YouTube y YouTube Music (.tiktok, .youtube, .yt)
- Texto a voz (.tts usando edge-tts) y efectos de audio (.audio / .fx / .voice)
- Extracción de audio a MP3 (.mp3 / .tomp3 / .extractaudio)
- Guardado y gestión de stickers personales
- Moderación, bienvenida y reglas del grupo (.add, .kick, .promote, .rules, .setrules, .bienvenida)
- Utilidades del grupo (.poll, .clima, .traducir, .qr, .afk, .ship, .ruleta)
- Búsqueda web y herramientas de PC para el creador (solo con mención directa)
- Panel de control local y respaldos
- Almacenamiento en SQLite (memoria, estadísticas, encuestas, AFK)

El bot está diseñado para ser personalizable mediante `config.js` y puede operar en modo dueño (`owner`), todos los usuarios (`all`) o listas permitidas (`list`).

## 🔄 Fases y Cambios Recientes

El proyecto ha evolucionado a través de numerosas fases documentadas en `PLAN.md`. A continuación un resumen de los cambios más significativos (versión 3.5.0):

| Fase | Descripción | Fecha |
|------|-------------|-------|
| Fase 1 | Base y conexión (QR, sesión, reconexión automática) | 2026-12-05 |
| Fase 2 | Motor de comandos y `.s` (generación de stickers) | 2026-12-05 |
| Fase 3 | `.write` (texto sobre imágenes) | 2026-12-05 |
| Fase 4 | Guardados (`.save`, `.get`, `.list`, `.del`) | 2026-12-05 |
| Fase 5 | `.tiktok` (descarga de videos y stickers) | 2026-12-05 |
| Fase 5.5 | `.ss` (Sound Sticker - stickers animados con audio) | 2026-12-07 |
| Fase 6 | `.fotoaudio` (foto + audio → MP4) | 2026-12-07 |
| Fase 7 | Pulido (errores en español, casos límite, limpieza) | 2026-12-08 |
| Fase 8 | Moderación por IA y bienvenida | 2026-12-07 |
| ... | ... | ... |
| Fase 24 | SQLite, búsqueda web, utilidades, stats, seguridad, panel y watchdog | 2026-12-09 |
| Fase 25 | `.ss` detecta bucles de video y conserva el audio completo | 2026-12-11 |
| Fase 26 | `.ss` detecta sub-ciclos repetidos del cuerpo aunque cambien boca/texto | 2026-12-11 |
| Fase 27 | `.ss` entiende `completo`/`entero`, marcas `m:ss` y la IA expone `completo` | 2026-12-11 |
| Fase 28 | Se quita la inyección de vibe y los saludos canned | 2026-12-09 |
| Fase 29 | Modo camaleón total + anti-repetición | 2026-12-10 |
| Fase 30 | El bot responde solo por mención + reacciones corruptas | 2026-12-10 |
| Fase 31 | También responde al citar un mensaje del bot | 2026-12-10 |
| Fase 32 | Segunda personalidad: modo malvado con `.onEvil` / `.offEvil` | 2026-12-10 |
| Fase 33 | `.ss` vuelve a bajar de peso en videos largos y pesados | 2026-12-10 |
| Imágenes IA | Nuevo `.img` con Pollinations.ai y modo sticker | 2026-12-11 |
| Fase 34 | `"animao <link>"` manda el sticker en vez de responder `ss <link>` | 2026-12-11 |
| Fase 35 | `.ss` optimiza videos que repiten el mismo tramo en bucle | 2026-12-11 |

Para el historial completo de todos los cambios, ver `PLAN.md`, que documenta 35 fases y correcciones desde el inicio del proyecto.

**Algunos hitos recientes:**

- **Fase 35 (2026-12-11):** `.ss` detecta videos que repiten el mismo tramo y codifica solo la intro + un ciclo conservando todo el audio
- **Fase 34 (2026-12-11):** "animao \<link\>" manda el sticker en vez de responder `ss <link>`
- **Imágenes IA (2026-12-11):** nuevo `.img` con Pollinations.ai, también como sticker
- **Fase 32 (2026-12-10):** modo malvado con `.onEvil` / `.offEvil`
- **Fase 30 (2026-12-10):** el bot solo responde por mención, cita o comando (no a toda la charla del grupo)
- **Fase 24 (2026-12-09):** SQLite, búsqueda web, utilidades del grupo, seguridad, panel y watchdog
- **Comandos de audio:** `.audio` / `.fx` / `.voice` (efectos) y `.mp3` / `.tomp3` / `.extractaudio` (extracción)
- **Utilidades:** `.afk`, `.traducir`, `.ship`, `.ruleta`, `.clima`, `.qr`, `.poll` / `.cerrarpoll`

## 🛠️ Instalación

```powershell
# 1. Clona o ingresa al directorio del proyecto
cd bot-stickers

# 2. Instala las dependencias npm
npm install

# 3. Configura las variables de entorno
cp .env.example .env
# Edita .env con tus claves API (GEMINI_API_KEY, TAVILY_API_KEY, BRAVE_API_KEY, PANEL_TOKEN)

# 4. Inicia el bot
npm start
```

> **Requisitos previos:**
> - Node.js >= 20.12.0
> - FFmpeg instalado y disponible en el PATH (en Windows: `C:\ffmpeg\bin`)
> - yt-dlp descargado en `C:\yt-dlp`
> - Cuenta de WhatsApp para vincular mediante QR

## ⚙️ Configuración

El archivo principal de configuración es `config.js`. Las principales opciones incluyen:

| Configuración | Descripción |
|--------------|-------------|
| `respondTo` | `'owner'` (solo tu cuenta), `'all'` (cualquiera), `'list'` (tu cuenta + allowedJids) |
| `allowedJids` | Lista de JIDs permitidos para comandos |
| `onlyGroupJid` | Grupo específico donde los comandos funcionan (opcional) |
| `pack` / `author` | Pack y autor para los stickers generados |
| `tts` | Configuración de texto a voz (voz, rate, volume, pitch) |
| `database` | Configuración de SQLite (backup, keepBackups) |
| `security` | Límites de tasa por comando |
| `panel` | Panel web local (127.0.0.1:8787) |

Ver `config.js` para la configuración completa con todos los valores y defaults.

## 📝 Comandos Disponibles

El bot responde a comandos prefijados con `.` y a la IA mencionando `@pixelbot`. Los comandos con alias aceptan cualquiera de sus nombres. `.help` muestra esta misma lista dentro de WhatsApp.

### Stickers y edición

| Comando | Descripción |
|---------|-------------|
| `.s` | Genera un sticker estático de la imagen o video adjunto/citado |
| `.ss [-c] [inicio [fin]] [nombre]` | Genera un sticker animado (con sonido) de un video adjunto/citado o de un enlace de YouTube/TikTok. `-c`, `completo` o `entero` priorizan conservar la duración completa. Si el video repite el mismo tramo en bucle, codifica solo la intro + un ciclo (WhatsApp lo repite solo) y conserva el audio completo (bajo el límite de ~950 KB que reproduce WhatsApp). Si el bucle global no aparece pero el cuerpo del personaje repite su ciclo (aunque cambien la boca, el lip-sync o el texto), codifica solo ese sub-ciclo y mantiene el audio completo. Si no cabe entero con buena calidad, conserva el mayor tramo posible a calidad normal. `inicio`/`fin` en segundos o reloj (`1:59` = 119 s) recortan ese tramo (ej. `.ss 10` = del segundo 10 al final; `.ss 10 20` o `.ss 10-20` = del 10 al 20). También combina foto + audio o audio + foto |
| `.fotoaudio` | Adjunta una foto y responde a un audio: crea un video con la foto y el audio |
| `.write <texto>` | Crea un sticker con texto (acepta emojis; también responde a un mensaje) |
| `.img <descripción>` | Genera una imagen con IA (Pollinations.ai); agrega `sticker` para enviarla como sticker. También funciona pidiéndolo hablando a `@pixelbot` |

### Stickers guardados

| Comando | Descripción |
|---------|-------------|
| `.save <nombre>` | Guarda el sticker citado con el nombre indicado |
| `.get <nombre>` | Envía un sticker guardado |
| `.list` | Muestra la lista de stickers guardados |
| `.del <nombre>` | Borra un sticker guardado |

### Audio y voz

| Comando | Descripción |
|---------|-------------|
| `.yt <nombre o link>` | Busca en YouTube Music y envía la portada con título, artista, álbum y duración. Responde `sí` citando la tarjeta (o mencionando `@pixelbot`) para descargar el MP3, `@pixelbot cámbiala` para buscar otra o `@pixelbot no` para cancelar |
| `.tts <texto>` | Convierte texto a nota de voz (o lee el mensaje citado). Cambia la voz con `.tts voz=<id> <texto>` (ej. `voz=es-CO-SalomeNeural`) |
| `.mp3 [nombre]` | Extrae el audio puro de un video, sticker con sonido, nota de voz o audio citado/adjunto y lo envía como MP3 descargable de 192 kbps. En los sound stickers usa el audio embebido de WhatsApp (no el WebP), así que citar un sticker con sonido sí funciona. Acepta un nombre opcional (`.mp3 mi rola` → `mi_rola.mp3`); si el archivo no tiene pista de audio (sticker estático o video mudo) responde que no hay sonido. También funciona hablando: *"extrae el audio de este video"*, *"pásalo a mp3"*, *"saca el sonido de este sticker"* (alias `.tomp3` y `.extractaudio`) |
| `.audio <efectos>` | Aplica efectos a una nota de voz, audio o video citado/adjunto y lo devuelve como nota de voz. Efectos en inglés y en cualquier orden: `earrape`/`saturate`/`distort`, `bass`/`bassboost`, `echo`/`reverb`, `reverse`, `chipmunk`/`high`, `deep`/`demon`/`low`, `fast`, `slow`, `pitch <0.5-2>`, `speed <0.5-2>` (alias `.fx` y `.voice`). Ej: `.audio bass echo` |

### Descargas

| Comando | Descripción |
|---------|-------------|
| `.youtube <enlace>` | Descarga el video de YouTube con sonido; para un sticker animado usa `.ss <enlace>` |
| `.tiktok <enlace> [sticker]` | Descarga el video de TikTok (o sticker animado con `sticker`, duración completa o máx. 30 s si no cabe) |

### Administración, moderación y bienvenida

| Comando | Descripción |
|---------|-------------|
| `.add <número o @persona>` | Agrega a alguien al grupo (solo admins y con PixelBot admin) |
| `.kick @persona` | Expulsa a un miembro del grupo (solo admins y con PixelBot admin) |
| `.promote @persona` | Da admin a un miembro del grupo (solo admins y con PixelBot admin) |
| `.rules` | Muestra las reglas del grupo |
| `.setrules <texto>` | Cambia las reglas del grupo (solo el creador o admins) |
| `.bienvenida [@persona]` | Muestra cómo se ve la bienvenida del grupo (también "muéstrame la bienvenida") |
| `.onEvil` | Activa el modo malvado (personalidad pesada, insultos y carrilla; solo el creador) |
| `.offEvil` | Desactiva el modo malvado y vuelve a la personalidad normal (solo el creador) |

`add`, `kick` y `promote` también se pueden pedir hablando ("agrega a 573001234567", "expulsa a Juan", "dale admin a Ana"); las acciones piden confirmación con `sí` / `no`.

### Utilidades del grupo

| Comando | Descripción |
|---------|-------------|
| `.poll <pregunta> \| <opción> \| <opción>` | Crea una encuesta nativa de WhatsApp (2 a 12 opciones) |
| `.cerrarpoll [id]` | Cierra la última encuesta abierta del chat (o la indicada) y publica los resultados |
| `.clima [ciudad]` | Clima actual con Open-Meteo (ciudad por defecto: Bogotá) |
| `.traducir <idioma> <texto>` | Traduce a es/en/pt/fr/it; también responde a un mensaje |
| `.qr <texto>` | Genera un código QR |
| `.afk [motivo]` | Te marca AFK y avisa si te mencionan; `.afk off` lo quita |
| `.ship @uno @dos` | Compatibilidad random entre dos personas (cotorreo) |
| `.ruleta [reto]` | Elige a alguien del grupo al azar con un reto |
| `.help` | Muestra la lista completa de comandos |

### IA, control y herramientas

| Comando | Descripción |
|---------|-------------|
| `@pixelbot <mensaje>` | IA que se adapta al chat, recuerda contexto y usa las herramientas del bot cuando hace falta |
| *buscar* | Pídele hablando que busque en internet datos recientes (herramienta `buscar`) |
| `.pausa` / `.reanuda` | Pausa o reanuda al bot (solo el creador) |
| `.estilo` | Muestra lo que la IA ha aprendido de cómo hablan en el chat (solo el creador) |
| `.reset` | Reinicia el estilo aprendido por la IA (solo el creador) |

La IA puede reenviar mensajes, votar en encuestas y, cuando el creador la menciona directamente, usar herramientas de PC (`pc_listar`, `pc_leer`, `pc_buscar`, `pc_editar`, `pc_escribir`) limitadas al proyecto `bot-stickers`.

Ver `PLAN.md` para el historial completo de cambios (35 fases documentadas).

## 🏗️ Arquitectura

### Estructura del Proyecto

```
bot-stickers/
├── package.json          # Dependencias y scripts
├── config.js             # Configuración principal
├── index.js             # Punto de entrada
├── PLAN.md              # Registro de fases y cambios
├── .env                 # Variables de entorno (no subir a git)
├── auth/                # Sesión de WhatsApp (no subirse a git)
├── data/
│   ├── stickers/        # Stickers guardados
│   ├── tmp/             # Archivos temporales
│   ├── ai-memory.json   # Memoria IA (migrado a SQLite)
│   ├── groups.json      # Configuración de grupos (migrado a SQLite)
│   └── pixelbot.sqlite  # Base de datos SQLite
├── commands/            # Comandos del bot
├── utils/               # Utilidades y middleware
├── scripts/             # Scripts de ayuda
└── web/                 # Panel web local
```

### Dependencias Principales

- `@whiskeysockets/baileys` v7.0.2 - Framework de WhatsApp (sin navegador)
- `better-sqlite3` - Capa de persistencia SQLite
- `express` / `ws` - Panel web local
- `sharp` - Procesamiento de imágenes
- `opentype.js` - Renderizado de fuentes Arial
- `wa-sticker-formatter` - Formateo de stickers
- `pino` - Logging
- `qrcode` - Generación de QR

## 📄 Licencia

Propietaria - Todos los derechos reservados. Consulta el archivo LICENSE para más detalles.

Los paquetes dependencias tienen sus propias licencias (principalmente MIT y Apache-2.0).

---

*Generado automáticamente based on the project structure and PLAN.md change log.*