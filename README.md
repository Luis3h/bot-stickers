# bot-stickers

Bot personal de WhatsApp para crear stickers, descargar videos y música, y jugar con una IA en los grupos. Está hecho con Node.js y [Baileys](https://github.com/WhiskeySockets/baileys), y responde a comandos con el prefijo `.` y a la IA mencionando `@pixelbot`.

El historial de cambios está en [PLAN.md](PLAN.md).

## Requisitos

Está pensado para **Windows** (usa rutas de fuentes de Windows y scripts de PowerShell).

- Node.js >= 20.12.0
- FFmpeg y ffprobe en el `PATH` (en Windows: `C:\ffmpeg\bin`)
- yt-dlp en el `PATH` (si lo tienes en `C:\yt-dlp`, agrega esa carpeta al `PATH`)
- Opcional: Python 3 con `edge-tts` para `.tts` (`pip install edge-tts`). Sin esto solo funciona el respaldo de Gemini si configuras `GEMINI_API_KEY`
- Una cuenta de WhatsApp para vincular mediante QR

## Instalación

```powershell
# 1. Clona o ingresa al directorio del proyecto
cd bot-stickers

# 2. Instala las dependencias (el postinstall parchea Baileys)
npm install

# 3. Copia y edita las variables de entorno
cp .env.example .env
# GEMINI_API_KEY, GROQ_API_KEY, TAVILY_API_KEY, BRAVE_API_KEY, PANEL_TOKEN,
# ALLOWED_JIDS, ONLY_GROUP_JID, CREATOR_JIDS, CREATOR_NAME

# 4. Inicia el bot
npm start
```

Otros scripts: `npm test` (tests), `npm run backup` (respaldo), `npm run reset:memory`, `npm run watchdog` e `npm run install-task`.

## Configuración

La configuración principal vive en `config.js`. Las claves y accesos van en `.env` (nunca lo subas al repositorio).

| Configuración | Descripción |
|---------------|-------------|
| `respondTo` | `'owner'` (solo tu cuenta), `'all'` (cualquiera), `'list'` (tu cuenta + `allowedJids`) |
| `allowedJids` | JIDs permitidos para comandos (desde `ALLOWED_JIDS`) |
| `onlyGroupJid` | Grupo donde funcionan los comandos (desde `ONLY_GROUP_JID`) |
| `pack` / `author` | Pack y autor de los stickers generados |
| `tts` | Voz, rate, volume y pitch del texto a voz |
| `database` | SQLite: respaldo al iniciar y cuántos respaldos conservar |
| `paths.backups` | Carpeta de respaldos (por defecto `%LOCALAPPDATA%\pixelbot\backups`, fuera de OneDrive porque incluyen `auth/`, `.env` y la base de datos) |
| `security` | Límites de tasa por comando |
| `panel` | Panel web local en `127.0.0.1:8787` |

Los JIDs de acceso y del creador se configuran en `.env` (`ALLOWED_JIDS`, `ONLY_GROUP_JID`, `CREATOR_JIDS`, `CREATOR_NAME`). Ver `config.js` para el resto de valores y sus defaults.

## Comandos

`.help` muestra la misma lista dentro de WhatsApp. Los comandos con alias aceptan cualquiera de sus nombres.

### Stickers y edición

| Comando | Descripción |
|---------|-------------|
| `.s` | Sticker estático desde la imagen o video adjunto/citado |
| `.ss [-c] [inicio [fin]] [nombre]` | Sticker animado con sonido desde video o enlace; una foto de Pinterest/X se convierte en sticker estático; rangos y modo completo ([detalles](docs/ss.md)) |
| `.fotoaudio` | Crea un video con la foto adjunta y el audio citado (o al revés) |
| `.write [estilo] <texto>` | Sticker Brat de texto en 6 estilos (`1`-`6` o nombre), con emojis |
| `.img <descripción>` | Imagen generada con IA (Pollinations.ai); agrega `sticker` para enviarla como sticker |

### Stickers guardados

| Comando | Descripción |
|---------|-------------|
| `.save <nombre>` | Guarda el sticker citado con ese nombre |
| `.get <nombre>` | Envía un sticker guardado |
| `.list` | Lista los stickers guardados |
| `.del <nombre>` | Borra un sticker guardado |

### Audio y voz

| Comando | Descripción |
|---------|-------------|
| `.yt <nombre o link>` | Busca en YouTube Music y muestra la tarjeta; responde `sí` para descargar el MP3 |
| `.tts <texto>` | Texto a nota de voz (o lee el citado); `voz=<id>` cambia la voz |
| `.mp3 [nombre]` | Extrae el audio de un video, sticker con sonido o audio a MP3 de 192 kbps (alias `.tomp3`, `.extractaudio`) |
| `.audio <efectos>` | Aplica efectos al audio o video y lo devuelve como nota de voz (alias `.fx`, `.voice`) |

### Descargas

| Comando | Descripción |
|---------|-------------|
| `.youtube <enlace>` | Descarga el video de YouTube con sonido |
| `.tiktok <enlace> [sticker]` | Descarga el video de TikTok, o sticker animado con `sticker` |
| `.dl <enlace> [documento]` | Descarga y envía el medio tal cual (video, audio o imágenes) de YouTube, TikTok, Pinterest, Facebook, X o Instagram. En X envía hasta 5 fotos de un tweet; en Pinterest, la imagen del pin; `documento` fuerza el envío como archivo |

Qué entrega cada plataforma:
- **YouTube, TikTok, Facebook e Instagram:** video (en carruseles de Instagram solo los slides de video; las imágenes estáticas no se entregan).
- **Pinterest:** video, o imagen del pin si yt-dlp pide cookies. Un pin de video que pida login no se confunde con su miniatura.
- **X:** video, o hasta 5 fotos del tweet vía FxEmbed, sin cookies ni cuenta.

### Administración, moderación y bienvenida

| Comando | Descripción |
|---------|-------------|
| `.add <número o @persona>` | Agrega a alguien al grupo (solo admins y con PixelBot admin) |
| `.kick @persona` | Expulsa a un miembro (solo admins y con PixelBot admin) |
| `.promote @persona` | Da admin a un miembro (solo admins y con PixelBot admin) |
| `.rules` | Muestra las reglas del grupo |
| `.setrules <texto>` | Cambia las reglas (solo el creador o admins) |
| `.bienvenida [@persona]` | Muestra cómo se ve la bienvenida del grupo |
| `.onEvil` | Activa el modo malvado (solo el creador) |
| `.offEvil` | Desactiva el modo malvado (solo el creador) |

`add`, `kick` y `promote` también se pueden pedir hablando; la acción pide confirmación con `sí` / `no`.

### Utilidades del grupo

| Comando | Descripción |
|---------|-------------|
| `.poll <pregunta> \| <opción> \| <opción>` | Crea una encuesta nativa (2 a 12 opciones) |
| `.cerrarpoll [id]` | Cierra la última encuesta abierta (o la indicada) y publica resultados |
| `.clima [ciudad]` | Clima actual con Open-Meteo (por defecto Bogotá) |
| `.traducir <idioma> <texto>` | Traduce a es/en/pt/fr/it; también responde a un mensaje |
| `.qr [estilo] [sticker] [--titulo "TEXTO"] <texto>` | Genera un QR clásico o con uno de los 22 estilos; acepta logo o fondo citado |
| `.afk [motivo]` | Te marca AFK y avisa si te mencionan; `.afk off` lo quita |
| `.ship @uno @dos` | Compatibilidad random entre dos personas |
| `.ruleta [reto]` | Elige a alguien del grupo al azar con un reto |
| `.help` | Muestra la lista completa de comandos |

### IA, control y herramientas

| Comando | Descripción |
|---------|-------------|
| `@pixelbot <mensaje>` | IA que se adapta al chat, recuerda contexto y usa las herramientas del bot |
| *buscar* | Pídele que busque en internet datos recientes |
| `.pausa` / `.reanuda` | Pausa o reanuda al bot (solo el creador) |
| `.estilo` | Muestra lo que la IA aprendió de cómo hablan en el chat (solo el creador) |
| `.reset` | Reinicia el estilo aprendido por la IA (solo el creador) |

La IA también puede reenviar mensajes, votar en encuestas y, cuando el creador la menciona directamente, usar herramientas de PC limitadas al proyecto.

### Estilos de `.qr`

23 estilos: el clásico con marco azul noche y 22 diseños full-bleed (Instagram, neón, circular, líquido, degradado, foto, azul, verde, insignia, memphis, 3D, app, mosaico, hexágonos, visor, cyber, oro, punteado, mancha, sombra, tech y bicolor).

![Showcase de los 23 estilos de .qr](assets/qr-styles-showcase.png)

### Estilos de `.write`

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

## Licencia

Propietaria - Todos los derechos reservados. Consulta el archivo LICENSE para más detalles.
