# bot-stickers

Bot personal de WhatsApp para crear stickers, descargar videos y música, y jugar con una IA en los grupos.

## 📦 Version

**3.7.0** - Ver `package.json` para detalles de dependencias.

> **Nota:** El registro detallado de cambios se encuentra en `PLAN.md`, que documenta todas las fases y correcciones implementadas desde el inicio del proyecto.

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

Hice este bot porque lo necesitaba. Las ideas y las pruebas son mías, y me apoyé en la IA como una herramienta más en mi flujo de trabajo.

## 🔄 Fases y Cambios Recientes

El proyecto ha evolucionado a través de numerosas fases. El historial completo de cambios (39 fases y correcciones desde el inicio del proyecto, con la fecha de cada una) está en [PLAN.md](PLAN.md).

**Algunos hitos recientes:**

- **Fase 39 (2026-12-14):** `.write` estrena 6 estilos Brat (`blanco`, `verde`, `remix`, `tachado`, `sweat` y `colores` animado), Auto-Fit de 210px a 26px y emojis a color (Twemoji con fallback al sistema)
- **Fase 38 (2026-12-14):** `.qr` estrena clásico con marco azul noche (`#243442` sobre `#EBF0F5`) y nueve estilos nuevos (`hexagono`, `visor`, `cyber`, `oro`, `punteado`, `mancha`, `sombra`, `tech`, `bicolor`) con corrección Q y matriz de al menos el 55% del área visible; los 13 estilos anteriores (`ig`, `neon`, `circular`, `liquid`, `degradado`, `foto`, `azul`, `verde`, `badge`, `memphis`, `3d`, `app`, `mosaic`) migran al mismo esquema full-bleed
- **Fase 37 (2026-12-14):** `.qr` con QR clásico por defecto y tarjetas SVG de 900x900 para los diseños modernos (`ig`, `neon`, `circular`, `liquid`, `degradado`, `foto`, `azul`, `verde`, `badge`, `memphis`, `3d`, `app`, `mosaic`), logo central, paletas por red social y salida sticker *(esquema reemplazado por el full-bleed de la Fase 38)*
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
> - FFmpeg y ffprobe instalados y disponibles en el PATH (en Windows: `C:\ffmpeg\bin`)
> - yt-dlp disponible en el PATH (si lo tienes en `C:\yt-dlp`, agrega esa carpeta al PATH)
> - Opcional: Python 3 con `edge-tts` para `.tts` (`pip install edge-tts`). Sin esto solo funciona el respaldo de Gemini si configuras `GEMINI_API_KEY`
> - Cuenta de WhatsApp para vincular mediante QR

## ⚙️ Configuración

El archivo principal de configuración es `config.js`. Las principales opciones incluyen:

| Configuración | Descripción |
|--------------|-------------|
| `respondTo` | `'owner'` (solo tu cuenta), `'all'` (cualquiera), `'list'` (tu cuenta + allowedJids) |
| `allowedJids` | Lista de JIDs permitidos para comandos (se lee de `ALLOWED_JIDS` en `.env`) |
| `onlyGroupJid` | Grupo específico donde los comandos funcionan (se lee de `ONLY_GROUP_JID` en `.env`) |
| `pack` / `author` | Pack y autor para los stickers generados |
| `tts` | Configuración de texto a voz (voz, rate, volume, pitch) |
| `database` | Configuración de SQLite (backup, keepBackups) |
| `paths.backups` | Carpeta de respaldos. Por defecto `%LOCALAPPDATA%\pixelbot\backups`, fuera de OneDrive: las copias incluyen `auth/`, `.env` y la base de datos |
| `security` | Límites de tasa por comando |
| `panel` | Panel web local (127.0.0.1:8787) |

Ver `config.js` para la configuración completa con todos los valores y defaults. Los JIDs de acceso y del creador se configuran en `.env` (`ALLOWED_JIDS`, `ONLY_GROUP_JID`, `CREATOR_JIDS`, `CREATOR_NAME`).

## 🎨 Estilos de `.qr`

23 estilos listos para usar: el clásico con marco azul noche y 22 diseños full-bleed (Instagram, neón, circular, líquido, degradado, foto, azul, verde, insignia, memphis, 3D, app, mosaico, hexágonos, visor, cyber, oro, punteado, mancha, sombra, tech y bicolor).

![Showcase de los 23 estilos de .qr](assets/qr-styles-showcase.png)

## ✍️ Estilos de `.write`

6 estilos Brat para stickers de texto. Se elige por número o nombre y el texto va después.

<table>
  <tr>
    <td align="center"><img src="assets/write-styles/01-blanco.png" width="160" alt="Estilo blanco"><br><strong>1. Blanco</strong><br><code>.write 1 Hola PixelBot</code></td>
    <td align="center"><img src="assets/write-styles/02-verde.png" width="160" alt="Estilo verde"><br><strong>2. Verde</strong><br><code>.write 2 Hola PixelBot</code></td>
    <td align="center"><img src="assets/write-styles/03-remix.png" width="160" alt="Estilo remix"><br><strong>3. Remix</strong><br><code>.write 3 Hola PixelBot</code></td>
  </tr>
  <tr>
    <td align="center"><img src="assets/write-styles/04-tachado.png" width="160" alt="Estilo tachado"><br><strong>4. Tachado</strong><br><code>.write 4 Hola PixelBot</code></td>
    <td align="center"><img src="assets/write-styles/05-sweat.png" width="160" alt="Estilo sweat"><br><strong>5. Sweat</strong><br><code>.write 5 Hola PixelBot</code></td>
    <td align="center"><img src="assets/write-styles/06-colores.webp" width="160" alt="Estilo colores animado"><br><strong>6. Colores</strong><br><code>.write 6 Hola PixelBot</code></td>
  </tr>
</table>

## 📝 Comandos Disponibles

El bot responde a comandos prefijados con `.` y a la IA mencionando `@pixelbot`. Los comandos con alias aceptan cualquiera de sus nombres. `.help` muestra esta misma lista dentro de WhatsApp.

### Stickers y edición

| Comando | Descripción |
|---------|-------------|
| `.s` | Genera un sticker estático de la imagen o video adjunto/citado |
| `.ss [-c] [inicio [fin]] [nombre]` | Genera un sticker animado (con sonido) de un video adjunto/citado o de un enlace de YouTube/TikTok. `-c`, `completo` o `entero` priorizan conservar la duración completa. Si el video repite el mismo tramo en bucle, codifica solo la intro + un ciclo (WhatsApp lo repite solo) y conserva el audio completo (bajo el límite de ~950 KB que reproduce WhatsApp). Si el bucle global no aparece pero el cuerpo del personaje repite su ciclo (aunque cambien la boca, el lip-sync o el texto), codifica solo ese sub-ciclo y mantiene el audio completo. Si no cabe entero con buena calidad, conserva el mayor tramo posible a calidad normal. `inicio`/`fin` en segundos o reloj (`1:59` = 119 s) recortan ese tramo (ej. `.ss 10` = del segundo 10 al final; `.ss 10 20` o `.ss 10-20` = del 10 al 20). También combina foto + audio o audio + foto |
| `.fotoaudio` | Adjunta una foto y responde a un audio: crea un video con la foto y el audio |
| `.write [estilo] <texto>` | Crea un sticker Brat con texto en 6 estilos (`1`-`6` o nombres: blanco, verde, remix, tachado, sweat, colores animado; acepta emojis y también responde a un mensaje) |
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

`add`, `kick` y `promote` también se pueden pedir hablando ("agrega a +00 000 000 0000", "expulsa a Juan", "dale admin a Ana"); las acciones piden confirmación con `sí` / `no`.

### Utilidades del grupo

| Comando | Descripción |
|---------|-------------|
| `.poll <pregunta> \| <opción> \| <opción>` | Crea una encuesta nativa de WhatsApp (2 a 12 opciones) |
| `.cerrarpoll [id]` | Cierra la última encuesta abierta del chat (o la indicada) y publica los resultados |
| `.clima [ciudad]` | Clima actual con Open-Meteo (ciudad por defecto: Bogotá) |
| `.traducir <idioma> <texto>` | Traduce a es/en/pt/fr/it; también responde a un mensaje |
| `.qr [estilo] [sticker] [--titulo "TEXTO"] <texto>` | Sin estilo genera el QR clásico con marco azul noche y módulos conectados. Estilos: `ig`, `neon`, `circular`, `liquid`, `degradado`, `foto`, `azul`, `verde`, `badge`, `memphis`, `3d`, `app`, `mosaic`, `hexagono`, `visor`, `cyber`, `oro`, `punteado`, `mancha`, `sombra`, `tech`, `bicolor` (con o sin `--`); adjunta o cita una imagen para usarla de logo (o de fondo con `foto`) |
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

Ver `PLAN.md` para el historial completo de cambios (39 fases documentadas).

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