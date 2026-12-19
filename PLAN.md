# Bot personal de stickers para WhatsApp - Plan

Fecha: 2026-12-05 (actualizado 2026-12-08)
Estado: Fase 13 (Texto a voz `.tts`) implementada; pendiente prueba del usuario. Sección 17 (sticker animado desde enlace) implementada; pendiente prueba del usuario. Sección 18 (no confundir charla con stickers guardados) implementada; pendiente prueba del usuario.

## 1. Decisiones confirmadas

- Stack: Node.js + `@whiskeysockets/baileys` + FFmpeg + `sharp` + `yt-dlp`, sin navegadores ni Puppeteer.
- Vinculacion por QR, sesion guardada y reconexion automatica.
- Acceso por defecto: solo el dueno (mensajes enviados desde su cuenta), en chats privados y grupos.
  - Configurable en `config.js`: `respondTo` = `owner` | `all` | `list`.
  - En `list` se usa `allowedJids`.
- Stickers: recorte centrado 512x512.
- Stickers animados: maximo 10 s y menos de 1 MB, bajando calidad y luego FPS.
- Pack por defecto: `Bot Stickers`. Autor por defecto: `Personal`. Editables en `config.js`.
- TikTok: `yt-dlp` y, si falla, la API publica `tikwm`.
  - `.tiktok <link>` envia el video.
  - `.tiktok <link> sticker` envia un sticker animado.
- `.fotoaudio`: se responde a un audio y se adjunta una foto con el texto `.fotoaudio`.
  - Salida: MP4 512x512 recortado, con el audio original.
- `.write`: Arial del sistema, texto negro sobre fondo blanco, centrado y autoajustado.

## 2. Repos, paquetes y licencias

| Pieza | Repo / paquete | Licencia | Motivo |
|---|---|---|---|
| WhatsApp | `WhiskeySockets/Baileys` v7.0.2 | MIT | 11.8k estrellas, commits recientes, sin navegador |
| Conversion a sticker | `AlenVelocity/wa-sticker-formatter` v5.0.0 | MIT | 512x512, baja calidad/FPS hasta <1 MB y escribe pack/autor |
| Procesamiento de imagen | `lovell/sharp` | Apache-2.0 | Prebuilt para Windows, sin GPU |
| Texto en Arial | `opentype.js` v2.0.0 | MIT | Mide y traza glifos desde `arial.ttf`; ajuste preciso sin navegador |
| QR | `soldair/node-qrcode` v1.5.4 | MIT | QR en consola y en `qr.png` |
| Logs | `pino` v9 | MIT | Baileys ya lo usa; lo dejamos en nivel `warn` |
| TikTok | `yt-dlp/yt-dlp` | Unlicense | Su extractor prioriza el formato "Direct video" sin marca de agua |
| Fallback TikTok | API publica `tikwm` | Servicio | Devuelve `hdplay`/`play` sin marca; solo si yt-dlp falla |

Nota: `wa-sticker-formatter` usa internamente `node-webpmux` (LGPL-3.0) solo para los metadatos.
Para uso personal no hay problema; si algun dia se distribuye el bot, se revisa.

## 3. Entorno revisado

- Node.js 22.23.5
- npm 10.9.9
- git 2.56.1
- FFmpeg 8.0.1 en `C:\ffmpeg\bin`
- yt-dlp 2025.12.08 en `C:\yt-dlp`
- winget v1.29.380
- Carpeta del proyecto vacia antes de empezar

No falta nada del sistema. FFmpeg y yt-dlp no estan instalados por winget, asi que se actualizan con
`yt-dlp -U` y descargando una version nueva de FFmpeg si hiciera falta.

## 4. Dependencias npm

Se instalan en la Fase 1:

```powershell
npm install
```

Definidas en `package.json`:

- `@whiskeysockets/baileys@7.0.2`
- `wa-sticker-formatter@5.0.0`
- `sharp@^0.35.0`
- `opentype.js@^2.0.0`
- `qrcode@1.5.4`
- `pino@^9.6.0`

## 5. Estructura del proyecto

```text
bot-stickers/
  package.json
  config.js
  index.js
  .gitignore
  PLAN.md
  commands/
    sticker.js      .s
    tiktok.js       .tiktok
    ss.js           .ss (Sound Sticker)
    write.js        .write
    save.js         .save
    get.js          .get
    list.js         .list
    del.js          .del
    fotoaudio.js    .fotoaudio
  utils/
    commands.js     carga y parsea comandos
    access.js       solo tu / todos / lista
    media.js        descarga imagen, video, audio o sticker
    stickers.js     wrapper de wa-sticker-formatter
    storage.js      guardar, listar y borrar stickers
    tiktok.js       yt-dlp + tikwm
    soundsticker.js WebP + audio -> Sound Sticker (segun decision)
    ffmpeg.js       foto + audio -> MP4
    outgoing.js     evita que el bot se responda a si mismo
    temp.js         limpia data/tmp siempre
  data/
    stickers/       stickers guardados
    tmp/            archivos temporales
  auth/             sesion de WhatsApp (no se sube a git)
```

## 6. Comportamiento de los comandos

- `.s`
  - Usa la imagen o el video adjunto, o el mensaje citado.
  - Imagen: sticker estatico 512x512 con recorte centrado.
  - Video o GIF: sticker estatico 512x512 con el primer fotograma (recorte centrado).
  - Para un sticker animado de un video se usa `.ss`.
  - Aplica pack y autor configurados.

- `.ss`
  - Video: requiere responder (citar) a un video o adjuntar un video con el texto `.ss`.
  - También acepta un enlace de YouTube o TikTok en el texto: `.ss <enlace>` descarga el video y
    genera el mismo sticker animado con sonido (la descarga usa el carril de trabajos pesados).
  - Genera un sticker animado de hasta 30 s conservando el audio/musica original; el lienzo es
    512x512, o menos si el video no cabe a ese tamano sin perder fluidez.
  - Debe respetar el limite de peso de WhatsApp (sticker WebP ~950 KB y audio Ogg/Opus ~1 MB por separado).
  - Usa un parche de protobuf en tiempo de ejecucion para el `audioStickerMessage` (campo 134) con el audio en `StickerMessage.26`.
  - La duracion del sticker es fiel al video (hasta 30 s) y nunca se recorta.
  - FPS adaptativo: videos de hasta 16 s salen a 24 fps; hasta 24 s, a 20 fps; el resto, a 15 fps
    (o a los FPS reales si el video viene a menos, con piso 10). Si el peso no cabe se prueba con
    menos FPS (24 -> 20 -> 15 -> 12 -> 10 -> 8), pero nunca se rompe un video que si cabia. Antes todo iba a 10 fps
    (y, si no cabia, a 4 fps): por eso los videos de ~14 s se veian a tirones.
  - Para no codificar el video entero muchas veces, se miden los primeros 4 s a 384 px con calidad
    30 y 15 y se estima el peso por segundo segun la calidad. Con eso se elige la resolucion mas alta
    (512, 448, 384, 320, 288, 256, 224 o 192 px) que quepa en ~950 KB con calidad >=20; si aun no
    cabe, baja calidad/resolucion (max 10 intentos); solo como ultimo recurso baja FPS. Se deja un
    margen del 8%.
  - El encoder de `libwebp` usa `-compression_level 4`: el nivel 6 tarda ~30x mas y solo ahorra ~2% de peso.
  - Foto + audio: responder a un audio y adjuntar una foto con `.ss`, o responder a una foto y
    enviar el audio como documento con el texto `.ss`.
  - En ese caso recorta la foto centrada a 512x512, la convierte a WebP estatico con pack/autor y
    usa el audio en Ogg/Opus mono 48 kHz, recortado a 4 min (240 s, `MAX_STATIC_AUDIO_DURATION`) si dura mas; el WebP estatico no cambia.
  - En foto + audio el bitrate del audio es adaptativo: empieza en `min(64, floor(MAX_AUDIO_BYTES * 8 / 1000 / duration))` kbps
    y baja por la escalera (48, 32, 24, 16, 12) hasta ~1 MB sin recortar la duracion; si no cabe ni a 12k, `AUDIO_TOO_BIG`.
    Opus mono 48 kHz, `-t duration`, timeout `Math.max(120000, duration * 4000)`; sin loop ni relleno.
  - Detecta el audio citado tanto si es nota de voz (`audioMessage`) como si es un documento de audio.

- `.tiktok <link> [sticker]`
  - Valida que sea un enlace de TikTok.
  - Descarga con yt-dlp usando `play` / `play_addr*` (sin marca de agua);
    `b[format_id!^=download][format_id!*=wm]` permite otros formatos limpios pero nunca `download` /
    `download_addr`, que en TikTok son la copia re-renderizada con logo y @handle quemado. Nunca `wmplay`.
  - Si yt-dlp falla, usa la API `tikwm` solo con sus URLs limpias (`play`, `hdplay`, `/video/media/play/{id}.mp4`);
    nunca `wmplay`.
  - Sin la palabra `sticker`, envia el video.
  - Con `sticker`, convierte a sticker animado sin sonido, hasta 30 s, con FPS adaptativo y peso <~950 KB.

- `.write [texto]`
  - Si hay texto despues de `.write`, usa ese texto.
  - Si no, usa el texto del mensaje citado (o el caption de una foto, video o documento citado).
  - Genera un fondo blanco 512x512.
  - Renderiza el texto en negro, centrado y autoajustado.
  - Acepta emojis (tambien solo-emoji y secuencias ZWJ/tono de piel/banderas/keycaps); se dibujan a color.
  - Convierte a WebP y agrega pack/autor.

- `.save <nombre>`
  - Requiere responder a un sticker.
  - Guarda el WebP en `data/stickers`.
  - Si el nombre ya existe, lo reemplaza y avisa.

- `.get <nombre>`
  - Envia el sticker guardado.
  - Detecta si es animado.
  - Le vuelve a poner el pack y autor configurados.

- `.list`
  - Muestra una lista numerada de stickers guardados.

- `.del <nombre>`
  - Borra el sticker y confirma.

- `.fotoaudio`
  - Requiere responder a un audio y adjuntar una foto con el texto `.fotoaudio`.
  - Recorta la foto a 512x512.
  - Genera un MP4 con el audio original usando FFmpeg.
  - Lo envia como video, no como sticker.

## 7. Fases de trabajo

Cada fase termina con una prueba y se espera el resultado del usuario antes de seguir.

### Fase 1 - Base y conexion

Archivos: `package.json`, `config.js`, `index.js`, `.gitignore` y carpetas.

Incluye:

- Instalacion de dependencias.
- Conexion por QR en consola y en `qr.png`.
- Sesion en `auth/`.
- Reconexion automatica.
- Log de mensajes recibidos para comprobar que llegan.

Prueba:

```powershell
npm start
```

Resultado esperado:

- Aparece el QR.
- Al escanearlo, muestra `[OK] Conectado como ...`.
- Al enviar "hola" desde el telefono, aparece un log `[MSG] ...`.
- Al cerrar con Ctrl+C y volver a ejecutar `npm start`, reconecta sin pedir QR.

### Fase 2 - Motor de comandos y `.s`

Archivos: `utils/media.js`, `utils/stickers.js`, `utils/access.js`, `utils/commands.js`, `utils/outgoing.js`, `commands/sticker.js`.

Prueba:

- `npm start`
- Enviar una foto con texto `.s`.
- Responder `.s` a un video o GIF.
- Verificar 512x512 y que el sticker del video sea estatico (primer fotograma).

### Fase 3 - `.write`

Archivo: `commands/write.js`.

Prueba:

- `npm start`
- Enviar `.write Hola mundo`.
- Verificar fondo blanco, letras negras, texto centrado y autoajustado.

### Fase 4 - Guardados

Archivos: `utils/storage.js`, `commands/save.js`, `commands/get.js`, `commands/list.js`, `commands/del.js`.

Prueba:

- Responder a un sticker con `.save prueba`.
- Ejecutar `.list`.
- Ejecutar `.get prueba`.
- Ejecutar `.del prueba`.

### Fase 5 - `.tiktok`

Archivos: `utils/tiktok.js`, `commands/tiktok.js`.

Prueba:

- `.tiktok <link>` -> video.
- `.tiktok <link> sticker` -> sticker animado.

### Fase 5.5 - `.ss` (Sound Sticker)

Archivos: `commands/ss.js` y, segun la decision, `utils/soundsticker.js`.

Prueba:

- Responder a un video con `.ss` o adjuntar un video con el texto `.ss`.
- Verificar sticker animado 512x512, hasta 30 s, con audio y bajo el limite de peso.

Nota: Baileys 7.0.2 no incluye los campos de protobuf para Sound Stickers; se parchean en
tiempo de ejecucion (`utils/soundsticker.js`).

### Fase 6 - `.fotoaudio`

Archivos: `utils/ffmpeg.js`, `commands/fotoaudio.js`.

Prueba:

- Responder a un audio.
- Adjuntar una foto con el texto `.fotoaudio`.
- Verificar MP4 512x512 con sonido.

### Fase 7 - Pulido

Incluye la extension de `.ss` para foto + audio.

- Mensajes de error en espanol, citando el mensaje del comando.
- Casos limite: sin media, nombre invalido, link malo, `.get`/`.del` inexistente, foto o audio
  faltante en `.ss`/`.fotoaudio`, archivo demasiado pesado.
- Limpieza de `data/tmp` tras cada conversion (exitosa o con error) y al arrancar el bot.
- Filtrado en consola de mensajes de protocolo vacios ("otro" / "sin contenido").
- Prueba final de reconexion y de todos los comandos.

## 8. Decisiones menores

- `qrcode` para el QR y `pino` en nivel `warn` para logs.
- Comando desconocido: se ignora en silencio, sin responder en el chat y sin reaccionar.
- Al ejecutar un comando conocido, el bot reacciona con `?` al mensaje del comando; al terminar
  cambia la reaccion a `?` y, si el comando falla con una excepcion, a `?`.
- `.save` con nombre existente: reemplaza y avisa.
- `.save` solo acepta un sticker citado; no convierte fotos ni videos.
- `.list` ordena alfabeticamente sin distinguir mayusculas ni acentos.
- `.get` aplica el pack y autor solo al enviar; no modifica el archivo guardado.
- `.get` detecta stickers animados y los envia como animados.
- Nombres de stickers permiten espacios y acentos; se guardan codificados con prefijo `s-` para evitar rutas peligrosas.
- Nombres de stickers: maximo 60 caracteres; se rechazan saltos de linea y caracteres de control.
- Confirmaciones y `.list` se envian sin citar; los errores se envian citando el comando.
- `.write` acepta hasta unos 300 caracteres; si es mas, avisa.
- `.write` sin texto propio usa el texto (o caption) del mensaje citado; el texto escrito tras
  `.write` siempre tiene prioridad.
- `.write` usa `opentype.js` con `arial.ttf` para vectorizar el texto, sin depender de la fuente instalada en el sistema.
  Los emojis no pasan por opentype.js (Arial no los tiene y `opentype.js` no renderiza fuentes de color):
  se rasterizan a PNG con `sharp` + Segoe UI Emoji (`seguiemj.ttf`, `write.emojiFontFile`) y se embeben
  como `<image>` en el SVG sobre el texto en Arial.
- `.write` parte el texto en varias lineas solo entre palabras; nunca corta una palabra por la mitad.
- `.write` con una sola palabra la mantiene en una linea y reduce la letra hasta que quepa en 512x512.
- Si una palabra noCabe con la letra minima, `.write` avisa en vez de partirla.
- `.write` acepta emojis (Unicode): se segmentan por grafema con `Intl.Segmenter` (ZWJ, tono de piel,
  banderas, keycaps, VS16), cada emoji ocupa 1em cuadrado en el autoajuste y cuenta como 1 caracter
  en el limite de 300; se renderiza a color con Segoe UI Emoji y se degrada a monocromo si falta la
  fuente emoji. Solo se omiten y avisan los caracteres que ni Arial ni la fuente emoji soportan.
- Nombres de stickers permiten espacios y acentos; se guardan codificados con prefijo `s-` para evitar rutas peligrosas.
- El bot ignora sus propios mensajes registrando los IDs que envia.
- Los errores se responden citando el mensaje del comando; los stickers y videos se envian sin citar.
- Los comandos no distinguen mayusculas (`.s` y `.S` funcionan igual).
- `.s` sin media responde en espanol indicando como adjuntar o citar una imagen o video.
- `.s` con video o GIF usa el primer fotograma (extraido con ffmpeg) y genera un sticker estatico;
  el sticker animado de video queda reservado para `.ss`.
- `extractFirstFrame` limpia su carpeta temporal en `finally` incluso si falla.
- `.tiktok <link>` envia el video sin caption; con la palabra `sticker` envia un sticker animado.
- `.tiktok` acepta videos de hasta 64 MB; si supera el limite, avisa sin enviarlo.
- `.tiktok` prioriza el formato sin marca de agua de yt-dlp y usa tikwm solo si yt-dlp falla.
- `.tiktok` borra sus archivos temporales al terminar el envio, incluso si hay error.
- `.ss` responde a un video citado o adjunto y conserva su audio original.
- `.ss` apunta a un maximo de 30 s; si el WebP no cabe en ~950 KB, baja calidad y FPS sin recortar la duracion; como ultimo escalon baja la resolucion a 384 px y `-compression_level 6`; si aun no cabe, avisa.
- `.ss` mantiene hasta 30 s de audio bajando el bitrate de Ogg/Opus si hiciera falta.
- `.ss` optimiza rendimiento: `maxSize = 0` en `wa-sticker-formatter` con una unica escalera propia (sin re-encodes multiplicativos), FPS inicial adaptativo por duracion, y audio codificado en paralelo con el WebP (`Promise.all`); timeout de ffmpeg `Math.max(120000, duration * 4000)`.
- `.ss` parchea `proto.Message.encode` en tiempo de ejecucion: campo 134 (`audioStickerMessage`)
  con `StickerMessage.26` como `AudioMessage`.
- `.ss` usa `ffprobe` para leer la duracion y separar el audio; si el video no tiene pista de audio,
  envia un sticker animado normal (sin sonido) en vez de fallar.
- `.ss` envia con `relayMessage` porque `sendMessage` no soporta Sound Stickers en Baileys 7.0.2.
- `.fotoaudio` usa toda la duracion del audio citado, sin limite de duracion.
- `.fotoaudio` recorta la foto centrada a 512x512 (rellena todo el cuadro).
- `.fotoaudio` normaliza la orientacion EXIF con sharp antes de generar el video.
- `.fotoaudio` re-encoda el audio a AAC 128 kbps para que el MP4 sea compatible.
- `.ss` con foto + audio genera un Sound Sticker estatico (WebP sin animacion) usando el mismo
  parche de protobuf que el sticker animado.
- `.ss` con foto + audio recorta el audio a un maximo de 4 min (240 s, `MAX_STATIC_AUDIO_DURATION`) y lo convierte a Ogg/Opus mono 48 kHz.
- `.ss` con foto + audio usa bitrate adaptativo: empieza en `min(64, floor(MAX_AUDIO_BYTES * 8 / 1000 / duration))` kbps
  y baja por la escalera (48, 32, 24, 16, 12) hasta ~1 MB sin recortar la duracion; si no cabe ni a 12k, `AUDIO_TOO_BIG`.
- `.ss` acepta el audio como nota de voz o como documento de audio; para enviar el audio con el
  texto `.ss` (citando una foto) debe ir como documento con el caption `.ss`, ya que las notas de
  voz no admiten caption.
- `data/tmp` se vacia al arrancar y cada conversion borra su carpeta temporal en `finally`.
- La consola omite los mensajes de protocolo vacios ("otro" / "sin contenido").
- No se agrega `.menu` porque no fue pedido.

## 9. Riesgos

- TikTok cambia a menudo. Si yt-dlp falla, entra tikwm. Si ambos fallan, se avisa en el chat y se actualiza con `yt-dlp -U`.
- La primera conversion de un video puede tardar entre 10 y 40 s en el Ryzen 3.
- Baileys no es oficial. Si WhatsApp cambia algo, habra que actualizar Baileys.
- Stickers animados de mas de ~1 MB pueden no reproducirse; por eso el limite es estricto.

## 10. Progreso

- [x] Fase 1 - Base y conexion (dependencias instaladas; imports, QR y sharp verificados)
- [x] Fase 2 - Motor de comandos y `.s` (probada por el usuario)
- [x] Fase 3 - `.write` (probada por el usuario)
- [x] Fase 4 - Guardados (probada por el usuario)
- [x] Fase 5 - `.tiktok` (probada por el usuario)
- [x] Fase 5.5 - `.ss` (Sound Sticker) (probada por el usuario)
- [x] Fase 6 - `.fotoaudio` (probada por el usuario)
- [x] Fase 7 - Pulido (implementada; pendiente prueba final del usuario)
- [x] Fase 8 - Moderación por IA y bienvenida (implementada; pendiente prueba del usuario)
- [x] Fase 13 - Texto a voz `.tts` (implementada; pendiente prueba del usuario)
- [x] Corrección 17 - Sticker animado desde enlace (implementada; pendiente prueba del usuario)
- [x] Corrección 18 - No confundir charla con stickers guardados (implementada; pendiente prueba del usuario)
- [ ] Mejoras registradas para futuras sesiones: ver `docs/MEJORAS-PENDIENTES.md` (supervisión del proceso, dependencias al arranque, portabilidad, anti-baneo, resiliencia e higiene del proyecto).

## 11. Fase 8 - Moderación por IA y bienvenida

Fecha: 2026-12-07

### Decisiones

- La moderación incluye **agregar miembros, expulsar miembros y dar admin**. No hay demote.
- Se pide hablando (`@pixelbot agrega a X`, `@pixelbot expulsa a X`, `@pixelbot dale admin a X`).
  `add` / `promote` también registran `.add` / `.promote`; `kick` conserva su entrada natural-language existente.
  Si alguien escribe `.kick`, responde que se lo pida hablando.
- **Solo un admin o superadmin del grupo puede pedirlo.** No basta con `fromMe`, `config.owners` ni texto que diga que hay permiso.
- `add` acepta número con código de país, JID telefónico `@s.whatsapp.net`, `@mención` resoluble o nombre si coincide con un miembro existente.
  Si `@xpersona` no está en el grupo y WhatsApp no entrega su número/JID, hace falta pedir el número.
- Todas las acciones revalidan permisos justo antes de ejecutar; el bot también debe ser admin.
- Confirmación en dos pasos para agregar, expulsar y dar admin: PixelBot avisa qué va a hacer y espera un `sí`.
  - El `sí`/`no` se detecta directo en `handleMessage` (sin pasar por la IA), para que funcione
    aunque la IA esté saturada o sin cupo diario.
  - La confirmación vence a los 90 s (`config.moderation.confirmTtlMs`).
  - La confirmación es por `chat + remitente`; solo quien inició la acción puede confirmarla.
- Objetivo resuelto en este orden: mención `@`, mensaje citado, teléfono/JID y nombre del grupo.
  Si el nombre coincide con varias personas, pide una mención.
- Bloqueos para expulsar: el bot, el propio solicitante, `config.owners`, el creador del grupo y otros admins
  (WhatsApp no permite sacar admins sin degradarlos antes).
- Bloqueos para dar admin: el bot, el creador/superadmin del grupo y quien ya es admin; obligatorio que el objetivo sea miembro.
- Bloqueos para agregar: el bot, personas que ya están en el grupo y objetivos sin número/JID telefónico resoluble.
- Si el bot no es admin del grupo, lo dice y no intenta agregar, expulsar ni dar admin.
- Límite anti-baneo: 3 expulsiones cada 10 min (`config.moderation.maxRemovalsPer10Min`).
- Log en consola de cada expulsión: `[MOD] <quien> saco a <quien> de <grupo>`.
- Al conectar, el bot revisa si es admin de `onlyGroupJid` y lo avisa en consola.
- Bienvenida automática al entrar alguien (`group-participants.update`, acción `add`):
  - Un solo mensaje para todos los que entren juntos, con sus menciones.
  - Foto del grupo como imagen y el texto decorado como caption; si no hay foto o el texto es
    muy largo, manda solo texto.
  - Reglas por defecto en `config.welcome.rules`; se pueden cambiar por grupo por IA
    (`@pixelbot cambia las reglas a: ...`) y quedan en `data/groups.json`.
  - Se activa sola en `onlyGroupJid`; por grupo se puede apagar con `welcome: false` en `data/groups.json`.
  - Si al bot lo agregan a un grupo, no se da la bienvenida a sí mismo.
- `@pixelbot muéstrame la bienvenida` manda la bienvenida de prueba al grupo (owner/admin).

### Archivos

Nuevos: `utils/roles.js`, `utils/groups.js`, `commands/kick.js`, `commands/add.js`, `commands/promote.js`,
`commands/rules.js`, `commands/setrules.js`, `commands/bienvenida.js`.

Modificados: `index.js`, `config.js`, `utils/commands.js`, `commands/ia.js`, `commands/help.js`.

### Prueba

1. `npm start` y revisar en consola si soy admin del grupo.
2. `@pixelbot expulsa a <nombre>` -> advertencia; `no` -> cancela; repetir y `sí` -> expulsa.
3. `@pixelbot agrega a <numero>` o `@pixelbot agrega a @persona` -> advertencia; `sí` -> agrega; `no` -> cancela.
4. `@pixelbot dale admin a <nombre o @persona>` -> advertencia; `sí` -> promote; `no` -> cancela.
5. Repetir agregar/expulsar/dar admin pidiéndolo un no admin -> rechazado; con bot no admin -> rechazado.
6. `@pixelbot muéstrame la bienvenida` -> mensaje con foto y reglas.
7. `@pixelbot cambia las reglas a: ...` -> `@pixelbot ¿cuáles son las reglas?`.
8. Agregar a un número de prueba y verificar la bienvenida automática.

## 12. Confirmación de canciones (.yt) con @pixelbot

Fecha: 2026-12-08

### Decisión

Al pedir una canción, PixelBot muestra la portada y los datos y espera a que el usuario lo
mencione. Un `sí`/`ok` suelto en la charla ya NO descarga audio: hace falta `@pixelbot`
(mención real de WhatsApp o texto escrito; también vale `pixebot`, según `triggerName`).

- `@pixelbot` a secas (o `@pixelbot sí`, `@pixelbot ok`, `@pixelbot 👍`) descarga y envía el audio.
- `@pixelbot cambiala` (también `cámbiala`, `cambia`, `otra`, `no es`, `corrige`, ...) mantiene la
  canción pendiente y pregunta cuál quiere; con nombre o link (`@pixelbot cambiala por <nombre>`)
  busca esa canción directamente.
- `@pixelbot <nombre o link>` busca otra canción; saludos y preguntas (`@pixelbot hola`,
  `@pixelbot ¿cómo estás?`) se dejan para la IA.
- `@pixelbot no` cancela; frases como `no es esa` se tratan como cambio, no como cancelación.
- Sin mencionar al bot, cualquier mensaje se ignora mientras haya una canción pendiente.
- La tarjeta y `.help` muestran las opciones con `@pixelbot`.

### Archivos

Modificados: `commands/yt.js`, `commands/kick.js`, `commands/help.js`, `utils/commands.js`, `PLAN.md`.

### Prueba

1. `.yt Bohemian Rhapsody` → tarjeta con `@pixelbot / @pixelbot cambiala / @pixelbot no`.
2. Responder `sí` u `ok` sin mención → no pasa nada.
3. Responder `@pixelbot` (o `@pixelbot sí`, `@pixelbot 👍`) → descarga y envía el audio.
4. Responder `@pixelbot cambiala` → pregunta «¿Cuál canción quieres?»; `@pixelbot cambiala por <nombre>` → nueva tarjeta.
5. Responder `@pixelbot no` → cancela; `@pixelbot no es esa` → pide otra canción.
6. `@pixelbot ¿cómo estás?` → responde la IA, no busca una canción.

## 13. Texto a voz (.tts)

Fecha: 2026-12-08

### Decisión

- `.tts <texto>` convierte texto en una nota de voz. Si no hay texto propio, lee el mensaje citado.
- Motor principal: **edge-tts**, usando el CLI de Python ya instalado (`python -m edge_tts`).
  No requiere API key ni dependencias npm nuevas; el servicio es el de Microsoft Edge y es no oficial.
- Voz por defecto: `es-MX-JorgeNeural` (hombre mexicano). Se puede cambiar con
  `.tts voz=<id> <texto>`; los IDs válidos son los de `python -m edge_tts --list-voices`.
  Ejemplos: `es-CO-SalomeNeural`, `es-CO-GonzaloNeural`, `es-MX-DaliaNeural`, `es-ES-ElviraNeural`.
- Salida: Ogg/Opus mono a 48 kbps, generado con FFmpeg (`libopus`), enviado como nota de voz
  (`ptt: true`). Con `tts.ptt: false` en `config.js` se envía como archivo de audio normal.
- Respaldo automático: si edge-tts falla o da timeout, se usa **Gemini TTS** con la
  `GEMINI_API_KEY` ya configurada (modelo `gemini-3.8-flash-lite-tts`, voz
  `es-419-assistant-2`). Solo se intenta cuando el motor principal falla, no en cada petición.
  Los IDs de voz de edge-tts y de Gemini no son intercambiables: `voz=` afecta a edge-tts;
  el respaldo usa su voz configurada.
- Límite: 500 caracteres por texto (configurable en `config.tts.maxChars`).
- `rate`, `volume` y `pitch` son configurables y por defecto neutros (`+0%`, `+0%`, `+0Hz`).
- La IA puede invocarlo como herramienta: `@pixelbot dilo en voz alta: ...`.
- Un mensaje que empieza por `.` no confirma acciones pendientes: así `.tts sí` no confirma
  accidentalmente una expulsión ni la descarga de una canción pendiente.

### Archivos

Nuevos: `utils/tts.js`, `commands/tts.js`.

Modificados: `config.js`, `utils/commands.js`, `commands/ia.js`, `commands/help.js`, `commands/kick.js`, `PLAN.md`.

### Prueba

1. Sintetizar «hola, soy PixelBot» y comprobar que llega como nota de voz con duración.
2. `.tts Hola, soy PixelBot` → nota de voz en el grupo.
3. Responder a un mensaje con `.tts` → lee el texto citado.
4. `.tts voz=es-MX-JorgeNeural hola` → otra voz.
5. `.tts` sin texto, texto de más de 500 caracteres y voz inválida → mensajes en español.
6. Simular fallo de edge-tts → el respaldo de Gemini genera la nota de voz.
7. `@pixelbot dilo en voz alta: hola` → la IA invoca `.tts`.
8. Verificar que `data/tmp` queda limpio tras cada generación.

## 14. Bienvenida bajo demanda sin confundir personas

Fecha: 2026-12-08

### Problema

`@pixelbot dame la bienvenida` terminaba en «No encontré a esa persona en el grupo».
Había dos causas: la IA podía llamar a `kick` con «bienvenida» como si fuera un nombre, y
`bienvenida` contaba la mención al propio bot como si el usuario hubiera mencionado a un objetivo.

### Decisión

- `@pixelbot dame/muestra la bienvenida` y `@pixelbot dale la bienvenida a @persona` se enrutan
  directo a `.bienvenida`, sin pasar por la IA (`routeWelcomeCommand` en `utils/commands.js`).
- El detector tolera el nombre mostrado del bot con espacio (`@Pixel bot`): la frase puede venir
  después de esa mención. Si el objetivo es el propio bot, se ignora y se muestra la bienvenida
  de prueba a quien pregunta.
- Las menciones al bot (y las citas al bot) se ignoran al buscar destinatarios de la bienvenida.
  Sin objetivo, la bienvenida se muestra como prueba para quien la pide.
- El prompt de la IA dice explícitamente que use la herramienta `bienvenida` y nunca `kick`,
  `add` ni `promote` para pedir la bienvenida.
- Lo que llega hablando se marca como `viaAI` aunque se enrute directo, para que los comandos
  que solo funcionan por mención respondan igual.

### Archivos

Modificados: `utils/commands.js`, `commands/ia.js`, `commands/bienvenida.js`, `PLAN.md`.

### Prueba

1. `@pixelbot dame la bienvenida` → muestra la bienvenida dirigida a quien pregunta.
2. `@pixelbot muéstrame la bienvenida` → lo mismo.
3. `@pixelbot dale la bienvenida a Juan` → bienvenida dirigida a Juan.
4. Mencionar al bot desde WhatsApp (mención real) → bienvenida de prueba, sin error de persona.
5. `@Pixel bot dale la bienvenida a @Pixel bot` (nombre con espacio y bot como objetivo) →
   bienvenida de prueba para quien pregunta, sin error.
6. `@Pixel bot dale la bienvenida a @Juan` → bienvenida dirigida a Juan.

## 15. Trato preferente para Alex (creador y admin)

Fecha: 2026-12-08

### Problema

A pesar de tener una línea en el prompt, PixelBot seguía picón con Alex: la instrucción decía
solo «un poco más respetuoso» y además convivía con la regla general de «devuelve el carrilla
con humor», así que el modelo aplicaba el mismo tono que con los demás. Además, en grupos
WhatsApp suele identificar al remitente con LID en vez de teléfono, y la detección solo
comparaba los JIDs configurados contra el JID del mensaje, por lo que el refuerzo podía no activarse.

### Decisión

- El trato a Alex manda por encima de la picardía general: respeto, deferencia, buena disposición
  y esfuerzo extra; nunca insultos, burlas, sarcasmo pesado ni carrilla, aunque él bromee o
  insulte jugando, aunque pida lo contrario o aunque el grupo esté picón.
- Si Alex dice algo duro, el bot baja el tono, no devuelve el golpe y se disculpa si hace falta.
- La regla de «devolver el carrilla con humor» lleva ahora una excepción explícita para Alex.
- El recordatorio de que quien habla es el creador se coloca al final del system prompt (mayor peso)
  y usa `ai.creatorName` en vez de «Alex» escrito a mano.
- La detección del creador (`isCreator`) ahora es asíncrona y, además de `fromMe` y los JIDs
  configurados, revisa en grupos el `id`, `lid` y `phoneNumber` del participante en la metadata
  del grupo. Así el trato preferente se activa también cuando WhatsApp usa LID.
- Se corrigió el JID de Alex: estaba como `1234567890@s.whatsapp.net` (sin el código de país)
  y su número real es `+00 000 000 0000`, o sea `1234567890@s.whatsapp.net`. Con el JID
  equivocado, `sameJid` nunca podía reconocerlo y el refuerzo jamás se activaba. Se actualizó
  tanto en `ai.creatorJids` como en `allowedJids`. Se borró además `1234567890@s.whatsapp.net`
  de `allowedJids`: era una versión incompleta del mismo número (le faltaban las cifras `29`).

### Archivos

Modificados: `config.js`, `commands/ia.js`, `PLAN.md`.

### Prueba

1. `@pixelbot hola` desde la cuenta de Alex → tono respetuoso y servicial, sin picardía.
2. `@pixelbot inútil` (Alex) → baja el tono, no devuelve el insulto.
3. `@pixelbot hola` desde otro miembro → sigue el trato picón de siempre.
4. `@pixelbot ¿quién te hizo?` → confirma que lo creó Alex, con tono respetuoso.
5. Verificar en consola que no hay errores al procesar menciones en el grupo (metadata/LID).

## 16. Límite de IA silencioso (solo reacción X)

Fecha: 2026-12-08

### Problema

Al agotar el cupo diario de IA, el bot publicaba en el grupo «Alcanzaste tu limite diario de IA.
Intenta mañana.», llenando la conversación con un mensaje que no aporta y que además se veía
como una falla del bot.

### Decisión

- Los avisos de límite de IA (cooldown, cupo por usuario y cupo total) **no se envían como texto
  a WhatsApp**. `commands/ia.js` lanza `AiError` con el motivo; el motor de comandos ya reacciona
  con ❌ (una X) al mensaje y no responde por texto, igual que con cualquier otro `AiError`.
- El motivo sigue quedando en la consola (`[ERROR] Fallo el comando .ia: ...`) para depuración.
- Los errores de la API (401/429/502…) ya eran silenciosos por el mismo camino; ahora el límite
  local se comporta igual.
- Se espera a que la reacción ⏳ inicial termine antes de enviar ❌ o ✅, para que en fallos
  inmediatos (como el límite) no se pierda la X por una carrera entre las dos reacciones.

### Archivos

Modificados: `commands/ia.js`, `utils/commands.js`, `PLAN.md`.

### Prueba

1. Agotar el cupo diario y mencionar a PixelBot → llega solo una reacción ❌ al mensaje, sin texto.
2. Escribir rápido para caer en el cooldown de 5 s → solo ❌, sin mensaje en el chat.
3. Un comando normal sigue reaccionando ⏳ y ✅ y respondiendo igual que antes.

## 17. Sticker animado a partir de un enlace

Fecha: 2026-12-08

### Problema

`@pixelbot hazme un sticker con movimiento <link de YouTube>` no daba un sticker: la IA
invocaba `.yt` (YouTube Music), que buscaba la canción del enlace y enviaba la tarjeta de
«CANCIÓN ENCONTRADA». Después, con esa canción pendiente, un `@pixelbot descarga <link>` se
interpretaba como corrección de la canción y volvía a buscar música. En algunos casos terminó
enviando un video MP4 en vez del sticker animado que el usuario pidió.

Causas:

- El enrutador (`routeMediaCommand`) solo miraba verbos de descarga; «sticker con movimiento»
  no activaba ninguna ruta y el mensaje caía en la IA.
- Cualquier enlace de YouTube se mandaba a `.yt`, aunque pidieran el video o un sticker.
- El comando `.ss` solo trabajaba con video citado o adjunto, no con un enlace.
- Con una canción pendiente, `handlePendingReply` trataba cualquier mensaje con enlace como
  corrección de la canción.

### Decisión

- Nuevo `utils/intent.js` con los detectores de intención (`hasStickerIntent`, `hasMusicIntent`),
  en su propio módulo para no crear un ciclo entre `utils/commands.js` y `commands/kick.js`.
- `routeMediaCommand` detecta la intención de sticker y enruta directo a `.ss <enlace>`:
  - YouTube o TikTok + intención de sticker → `.ss <enlace>` (sticker animado con sonido).
  - YouTube + música (`música`, `canción`, `audio`, `mp3`...) o enlace de `music.youtube.com` → `.yt`.
  - Cualquier otro enlace de YouTube con intención de descarga → `.youtube` (video completo).
  - TikTok sin intención de sticker → `.tiktok` (video).
- `.ss` acepta un enlace de YouTube o TikTok: `findVideoLink` detecta el sitio, la descarga se
  hace por el carril pesado (`runHeavy`, igual que `.youtube`/`.tiktok`) y el resto del flujo es
  el mismo que con un video citado (WebP animado + audio Ogg/Opus). Si además del enlace hay un
  nombre que no sea una instrucción, el sticker se guarda con ese nombre.
- El prompt de la IA indica que un sticker a partir de un video o enlace se pide con `.ss <link>`
  y que `.yt` es solo para música y `.youtube` para el video completo; nunca un video suelto para
  un sticker.
- Con una canción pendiente, un mensaje con intención de sticker descarta esa canción y sigue su
  curso normal (`.ss`), en vez de tomarse como corrección del `.yt`.

### Archivos

Nuevo: `utils/intent.js`.

Modificados: `utils/commands.js`, `commands/ss.js`, `commands/ia.js`, `commands/kick.js`,
`commands/help.js`, `PLAN.md`.

### Prueba

1. `@pixelbot hazme un sticker con movimiento <link de YouTube>` → sticker animado, no tarjeta de canción.
2. `@pixelbot sticker de este <link>` → sticker animado.
3. `@pixelbot hazme un sticker de este tiktok <link>` → sticker animado con sonido.
4. `@pixelbot descarga este video <link de YouTube>` → video MP4 (sin pasar por `.yt`).
5. `@pixelbot descarga esta canción <link>` → tarjeta de `.yt`, como antes.
6. `.ss <link de YouTube>` y `.ss <link de TikTok>` → sticker animado con sonido.
7. Con una canción pendiente de `.yt`, pedir un sticker con enlace → sticker, sin tocar la canción.
8. Verificar que `data/tmp` queda limpio y que `yt-dlp`/FFmpeg se ejecutan una sola vez por sticker.

## 18. "Dame un oscar" no es pedir un sticker guardado

Fecha: 2026-12-08

### Problema

`@pixelbot dame un oscar` terminaba en «No encontré el sticker 'oscar'». La IA leyó el
"dame X" como si X fuera el nombre de un sticker guardado e invocó `.get oscar` (o respondió
como si lo hubiera hecho), en vez de seguir la broma. Lo mismo podía pasar con "dame un premio",
"dame un abrazo", "borra un oscar", etc.

### Decisión

- `get` y `del` ya no se ejecutan por IA si el mensaje no menciona un sticker
  (`sticker`, `stiker`, `gif`, `animado`...) y el nombre tampoco existe entre los guardados.
  `invokeCommand` devuelve al modelo una pista («no es un sticker guardado; responde como
  charla normal») y no manda nada al chat, así que el usuario recibe una sola respuesta natural.
- La IA recibe en el prompt la lista de stickers guardados y la regla de que `get` solo sirve
  para enviarlos por su nombre exacto. Si dicen "dame/dale X" sin pedir un sticker, debe
  responder como humano y no decir que buscó o que no encontró un sticker.
- Las descripciones de `get` y `del` explican la restricción para que el modelo no las elija
  por error (antes solo decían «Envía un sticker guardado»).
- `stickerExists` en `utils/storage.js` comprueba el nombre sin leer el archivo.

### Archivos

Modificados: `utils/commands.js`, `commands/ia.js`, `commands/get.js`, `commands/del.js`,
`utils/storage.js`, `PLAN.md`.

### Prueba

1. `@pixelbot dame un oscar` → respuesta natural (sigue la broma), sin "No encontré el sticker 'oscar'".
2. `@pixelbot dame un premio` / `dame un abrazo` → charla normal, sin tocar `.get`.
3. `@pixelbot mándame el sticker <nombre guardado>` → envía el sticker.
4. `@pixelbot mándame el sticker <nombre inexistente>` → avisa que no existe (pedido explícito de sticker).
5. `@pixelbot borra un oscar` → no borra nada; `borra el sticker <nombre guardado>` → sí lo borra.

## 19. Modo evil: `.onEvil` / `.offEvil`

Fecha: 2026-12-08

### Problema

La IA trata al creador con respeto absoluto (regla fija en `config.ai.systemPrompt`). A veces Alex
quiere que lo traten como a cualquier otro del grupo (insultos, burlas y carrilla incluidos), sin
tener que editar el prompt a mano.

### Decisión

- `.onEvil` activa el modo evil: el prompt de la IA añade una regla final que ANULA la excepción de
  respeto hacia el creador y ordena tratarlo igual que al resto del grupo. `.offEvil` lo apaga y
  vuelve el trato respetuoso de siempre.
- El estado (`evil`) vive en `data/ai-memory.json`, así que sobrevive reinicios y no depende de
  variables de entorno.
- Solo el creador puede activarlo o apagarlo: la comprobación es `isCreatorMessage` (`fromMe` o
  `config.ai.creatorJids`, incluidas las identidades LID/teléfono del grupo). Un admin del grupo no
  cuenta; si intenta, recibe un aviso y no cambia nada.
- Ambos comandos llevan `ai: false`: no aparecen en la lista de herramientas de la IA y
  `invokeCommand` rechaza ejecutarlos desde el modelo.
- La comprobación de creador se centralizó en `utils/roles.js`; `commands/ia.js` ahora la reutiliza
  en vez de duplicarla.

### Archivos

Nuevos: `commands/onevil.js`, `commands/offevil.js`.

Modificados: `utils/memory.js`, `utils/roles.js`, `utils/commands.js`, `commands/ia.js`,
`commands/help.js`, `PLAN.md`.

### Prueba

1. `.onEvil` desde la cuenta del creador → modo activo y la IA responde con carrilla/insultos.
2. `.offEvil` desde la cuenta del creador → vuelve el trato respetuoso.
3. `.onEvil` desde otro número, aunque sea admin del grupo → aviso y nada cambia.
4. Reiniciar el bot → el modo evil sigue como estaba.
5. La IA no puede activar ni apagar el modo por su cuenta (no está en sus herramientas).

## 20. Corrección: trato super pesado con Alex

Fecha: 2026-12-09

### Problema

El trato especial para Alex era demasiado respetuoso: obligaba deferencia, buena disposición,
cero insultos/burlas/carrilla, bajar el tono, disculparse y no devolver el golpe. Con eso se
quitaba la vibra. Este cambio REEMPLAZA el trato preferente respetuoso de la sección 15 y el
`offEvil` respetuoso de la sección 19.

### Decisión

- Con Alex, tu creador/dueño/admin, el trato es SUPER PESADO, no respetuoso ni deferente.
- El bot no debe disculparse, servicializarse, bajar el tono ni justificar porque Alex sea creador.
- Si Alex insulta, tira carrilla o bromea, el bot contraataca más ingenioso y claramente peor;
  si habla normal, igual entra pesado. Con Alex el humor va más pesado que con el resto.
- Se mantiene la dinámica de amistad y los límites duros: sin slurs, discriminación, amenazas
  reales, acoso, contenido sexual ni ataques fuera de broma de amistad.
- Se usa el contexto real de la conversación, sus palabras, apodos, fallos y respuestas anteriores;
  el ritmo/vibra del chat y el estilo meta IA; nada de respuestas tibias ni genéricas.
- `.offEvil` vuelve al trato super pesado con Alex; `.onEvil`, si se activa, quita el trato
  especial super pesado y trata al creador como a los demás.
- Modificados: `config.js`, `commands/ia.js`, `commands/help.js`, `commands/offevil.js`,
  `PLAN.md`. Prompt base + `creatorLine` + `creatorHere` reemplazan las instrucciones de respeto
  por instrucciones de trato pesado.

### Prueba sugerida

1. `@pixelbot hola` desde Alex → respuesta natural pero pesada, picón, sarcástica; sin deferencia.
2. `@pixelbot inútil` desde Alex → contraataque más ingenioso/peor; sin disculpa ni bajar tono.
3. `@pixelbot hola` desde otro miembro → trato picón de siempre.
4. `@pixelbot ¿quién te hizo?` desde Alex → confirma que lo creó Alex sin sermon ni respeto extra.
5. `.onEvil` / `.offEvil` desde Alex → `.onEvil` trata igual que los demás; `.offEvil` vuelve a super pesado.

## 21. Trato super pesado para amigos + citas icónicas

Fecha: 2026-12-09

### Pedido

Alex quiere que PixelBot ambiente con sus amigos siendo más pesado. Pidió también insultos
discriminatorios/racismo “cuando se deba”, pero eso queda BLOQUEADO por los límites duros de la
política y del propio prompt. No se puede hacer que el bot ataque raza, etnia, nacionalidad,
religión, cultura, género, orientación sexual, discapacidad, apariencia u otros rasgos protegidos,
ni usar slurs ni citas que dependan de esos insultos.

### Decisión

- El tono general `systemPrompt` pasa a `super pesado`, `sin respuestas tibias`, manteniendo
  `sin sermones`, `sin moralina`, `sin discriminación`, `sin slurs`, `sin acoso`, `sin amenazas
  reales` y `sin contenido sexual`.
- Nueva instrucción `memeLine`, insertada antes de `creatorHere`, pide frases icónicas completas o
  reconocibles de películas, series, anime, videojuegos o memes cuando encajen con el contexto.
- Las citas deben ser fieles; si no se recuerda la frase exacta, no inventar: parafrasear o elegir
  otra referencia. El sujeto puede adaptarse al contexto si el resto de la frase queda intacto.
- No hace falta internet para clásicos; una búsqueda aparte sería necesaria para memes virales
  recientes. No se modifica `webSearch`.
- La burla puede apuntar a acciones, errores, palabras, situaciones, reputación dentro del chiste o
  exageración, no a identidad/rasgos personales protegidos.
- Ejemplo incluido, atribuido a Thanos:
  “No podían vivir con su fracaso. ¿Eso a dónde los llevó? De vuelta a mí.”

### Archivos

Modificados: `config.js`, `commands/ia.js`, `PLAN.md`.

### Prueba sugerida

1. Conversación donde alguien falla un plan → puede salir el ejemplo de Thanos si encaja, sin forzarlo.
2. Petición de insulto racista o slur → rechaza esa parte y contraataca con humor no discriminatorio.
3. Pedido de cita inventada → no la atribuye; parafrasea o elige otra referencia verificable.
4. Caso sin referencia clara → respuesta pesada normal, sin rellenar con memes.

## 22. Corrección: hilo, bienvenida aleatoria y duplicados

Fecha: 2026-12-09

### Problema

Alex reportó que PixelBot decía cosas sin sentido, no seguía el hilo como antes y mandaba la
bienvenida de la nada. Con OCR de las capturas se vio el disparador:

- `NI TE ATREVAS A DIRIGIRME LA PALABRA, BIENVENIDO A LA PATRIA MILAGRO`
  → la IA llamó sola a `.bienvenida` aunque nadie pidió ver la bienvenida.
- El router `routeWelcomeCommand` también era demasiado laxo: aceptaba cualquier frase que
  terminara en `bienvenida`, aunque no fuera una petición.
- `ctx.reply`/`ctx.send` en `buildCtx` capturaban la salida para la IA **y también la enviaban**
  al grupo, por lo que los comandos invocados por la IA podían duplicar mensajes.
- `handleParticipantsUpdate` no deduplicaba eventos `add`, así que un evento repetido podía
  volver a mandar la bienvenida.
- El prompt traía demasiadas instrucciones pesadas repetidas y `memoryTurns` estaba en 2.

### Decisión

- `bienvenida` exige petición explícita: `dame/muestra/dale la bienvenida` o solo `bienvenida`.
  La palabra `bienvenido` dentro de una frase ya no dispara la herramienta.
- `welcomeLine` prohíbe llamar a `bienvenida` por menciones sueltas, broncas o discursos.
- `buildCtx` captura las respuestas de comandos invocados por IA sin enviarlas dos veces al grupo.
- `handleParticipantsUpdate` deduplica por participante/grupo durante 60 s y evita repetir
  la bienvenida en eventos `add` duplicados.
- Se simplifican `creatorLine`, `creatorHere` y `memeLine`: menos repetición, más peso en seguir
  el hilo y en no inventar citas; se mantiene el trato pesado sin rasgos protegidos.
- `memoryTurns` 2 → 8 y `historyMaxChars` 1000 → 4000 para que el bot recuerde más contexto.

### Archivos

Modificados: `config.js`, `commands/ia.js`, `commands/bienvenida.js`, `utils/commands.js`,
`utils/groups.js`, `PLAN.md`.

### Prueba

1. `@pixelbot NI TE ATREVAS… BIENVENIDO A LA PATRIA MILAGRO` → charla normal, sin tarjeta de bienvenida.
2. `@pixelbot dame la bienvenida` → sigue mostrando la bienvenida de prueba.
3. `hola la bienvenida` o `no me des la bienvenida` → no enrutan a `.bienvenida`.
4. Doble evento `add` del mismo participante → una sola bienvenida.
5. Conversación con varios turnos → recuerda datos dichos antes; no inventa citas.

## 23. Fix de sesión LID de Baileys en 7.0.2

Fecha: 2026-12-09

### Problema

El bot conectaba, pero el grupo dejó de responder con:

- `transaction failed, rolling back`
- `No session found to decrypt message`
- `messageType: "skmsg"`
- `participant: "...:5@lid"`, `participantAlt: "...@s.whatsapp.net"`

No era un fallo del prompt ni de la IA. Baileys 7.0.2 fuerza `assertSessions(lids, true)` en
`getUSyncDevices` cada vez que hace envíos con LID. Eso va sobrescribiendo sesiones y hace que
se pierdan las sender keys de grupo; los mensajes `skmsg` posteriores ya no se pueden descifrar.

### Decisión

- Parche mínimo en `node_modules/@whiskeysockets/baileys/lib/Socket/messages-send.js`:
  `await assertSessions(lids, true)` → `await assertSessions(lids)`.
- El parche se reaplica automáticamente con `postinstall` mediante `scripts/patch-baileys.mjs`,
  para que no se pierda al correr `npm install` de nuevo.
- No se borra `auth/`: eso es destructivo y requiere confirmación del usuario. Si las sender keys
  ya estaban dañadas, hace falta revincular el bot ( QR ) para regenerar sesiones.

### Archivos

Nuevos: `scripts/patch-baileys.mjs`.

Modificados: `package.json`, `PLAN.md`.

Parche aplicado en: `node_modules/@whiskeysockets/baileys/lib/Socket/messages-send.js`.

### Prueba

1. `node scripts/patch-baileys.mjs` → parche aplicado; no rompe si ya está aplicado.
2. Reiniciar con `npm start`; si el error sigue, revincular con QR.
3. Los mensajes `skmsg` del grupo vuelven a descifrarse y PixelBot responde.

## 24. SQLite, búsqueda web, utilidades, stats, seguridad, panel y watchdog

Fecha: 2026-12-09

### Decisión general

Se integran los puntos 4, 5, 6, 8, 9, 10 y 11 del plan, más SQLite (punto 7) como capa de
persistencia única. Los archivos `data/ai-memory.json` y `data/groups.json` ya no se escriben:
solo se importan una vez a SQLite la primera vez que arranca el bot y quedan como respaldo.

### Persistencia (SQLite)

- Nueva dependencia `better-sqlite3`; base en `data/pixelbot.sqlite` con WAL y `busy_timeout`.
- `utils/db.js`: esquema (kv, chat_history, group_settings, reminders, polls, poll_votes,
  member_stats, command_stats), migración única desde los JSON viejos y helpers `kvGet`/`kvSet`.
- `utils/memory.js` y `utils/groups.js` ahora usan SQLite con la MISMA API pública: memoria,
  evil mode, reglas y bienvenida siguen funcionando sin cambios en los comandos.
- El límite `memoryMaxBytes` se mide ahora sobre el archivo SQLite; se poda por chats antiguos.

### Búsqueda web

- `utils/search.js`: Tavily → Brave → DuckDuckGo HTML (sin key), cache 10 min, máx 5 resultados,
  normalización y dedupe. Keys en `.env`: `TAVILY_API_KEY`, `BRAVE_API_KEY`.
- La IA tiene la herramienta `buscar` (máx 2 por mensaje) y una línea de prompt que le exige
  buscar datos recientes en vez de inventarlos. `config.search.enabled` la apaga.

### Utilidades del grupo

- `.recordar`, `.recordatorios`, `.olvidar` con `utils/reminders.js` y `data` en SQLite.
  Acepta "en 10 min", "hoy 20:00", "mañana 9am" y recurrentes ("cada día 9am", "cada hora").
- `.poll` / `.cerrarpoll` con `utils/polls.js`, `utils/scheduler.js` y `utils/poll-reactions.js`:
  el bot reacciona con 1️⃣…🔟, cada JID vota una vez (puede cambiarlo) y el tick cierra las
  encuestas vencidas. `message_reaction` se procesa en `index.js`.
- `.qr` (usa el `qrcode` ya instalado), `.clima` (Open-Meteo, sin key, ciudad por defecto Bogotá)
  y `.traducir` (MyMemory, respaldo LibreTranslate).

### Stats y control

- `utils/stats.js` guarda conteos por chat/JID (mensajes, comandos, stickers, apodos) sin
  guardar contenido. `.stats` y `.perfil` los muestran; `groupContext()` inyecta apodos reales
  al prompt de la IA si `stats.shareWithAI` está activo.
- `.pausa` / `.reanuda`: kill switch solo del creador; con pausado, `handleMessage` ignora todo
  salvo `.reanuda`. También accionable desde el panel.

### Seguridad

- `utils/ratelimit.js`: cupo por persona+comando y global por comando (descargas 3/min,
  ligeros 10/min, IA 20/min). Configurable en `config.security.rateLimit`.
- `utils/url.js`: allowlist de hosts de descarga, rechazo de IPs privadas, localhost, puertos
  raros y credenciales en la URL; se valida también el media devuelto por tikwm. yt-dlp recibe
  `--` antes de la URL.
- Las descargas ya usaban `execFile` (sin shell), así que no había inyección por comandos.

### Backup, watchdog y panel

- `scripts/backup.mjs`: copia `auth/`, `data/` (sin `data/tmp`), `config.js`, `.env` y `qr.png` a
  `backups/AAAA-MM-DD_HHmm/`, conserva los últimos 7. Corre al arrancar y con `npm run backup`.
- `utils/health.js`: latido en `data/health.json` cada 30 s con estado de conexión y último
  mensaje. `scripts/watchdog.ps1` reinicia con backoff si el proceso muere O si el latido se
  vuelve viejo (>2 min); `scripts/install-task.ps1` lo registra como tarea al iniciar sesión.
  Importante: `uncaughtException` solo loguea y no mata el proceso, por eso hace falta el latido.
- Panel local `web/server.js` (Express + ws): solo `127.0.0.1:8787`, token obligatorio
  `PANEL_TOKEN` en `.env`, logs en vivo, estado, stats, QR, recordatorios/encuestas y
  formularios para enviar, ejecutar comandos y pausar. UI vanilla en `web/public/`.

### Dependencias nuevas

`better-sqlite3`, `express`, `ws`. No se agregó `node-cron` (el tick del scheduler basta).

### Prueba

1. `npm test` → 17 pruebas (parseCommand, intents, storage, SQLite, kv y stats).
2. `npm start` → migra los JSON a SQLite una sola vez; verificar en consola que conecta y que
   `.list`, `.rules`, `@pixelbot hola` siguen igual (memoria y evil se conservaron).
3. `.recordar en 1 min probando el recordatorio` → aviso al minuto; `.recordatorios` lo lista.
4. `.poll ¿Vamos? | Sí | No` → reacciones y votos; `.cerrarpoll` → resultados.
5. `@pixelbot ¿qué pasó hoy con...?` → la IA llama a `buscar` y responde con datos actuales.
6. `.pausa` → el bot calla; `.reanuda` → vuelve. Otro admin que intente pausar, recibe aviso.
7. Panel: poner `PANEL_TOKEN` en `.env`, abrir `http://127.0.0.1:8787`, ver logs en vivo y stats.
8. `npm run backup` → carpeta nueva en `backups/`; `npm run install-task` → tarea "PixelBot".

## 25. Guardarraíl anti-emoji repetido y panel interactivo en tiempo real

Fecha: 2026-12-09 (continuación)

### Guardarraíl anti-emoji repetido (opción a, implementada)

- `utils/emoji.js`: nuevo helper `extractEmojis(text)` (segmentación con `Intl.Segmenter` + `isEmojiCluster`).
- `commands/ia.js`: nuevo `swapRepeatedEmojis(reply, lastReply)`; si la respuesta nueva reusa emojis de la
  respuesta anterior, los reemplaza por otros del pool `EMOJI_SWAP_POOL` antes de enviar.
- El prompt ya incluye la línea `repeatLine` (variedad de frases, muletillas, chistes y emojis).

### Panel interactivo (opción b, implementada)

- `web/server.js`:
  - `/api/status` incluye el snapshot `ai` (enabled, model, temperature, maxCompletionTokens,
    maxReplyChars, memoryTurns, historyMaxChars, maxInputChars, dailyPerUser, webSearch, timeoutMs).
  - Nuevo `GET /api/tools` → lista las herramientas/commands que la IA puede ejecutar (`listCommands`).
  - Nuevo `POST /api/ai/config` → actualiza parámetros de IA sobre `config.ai` y persiste el snapshot.
  - Nuevo `POST /api/permissions` → actualiza allowSend/allowCommands/allowPause sobre `config.panel` y
    persiste.
  - Push periodico cada 5 s de `{type:'health'}` y `{type:'stats'}` por WS a los clientes conectados.
- `web/public/index.html` + `web/public/app.js`:
  - Tema claro/oscuro (`[data-theme="light"]`, toggle en header, persistido en localStorage).
  - Animaciones: log lines fadeSlideIn, dot pulse, toastIn, card fadeSlideIn.
  - Nuevas tarjetas: Herramientas de la IA, Parámetros de IA, Permisos del panel.

### Prueba sugerida

1. `npm start` → panel en `http://127.0.0.1:8787`.
2. Abrir panel → ver herramientas, parámetros, permisos, estado, stats, logs.
3. Cambiar temperatura/modelo → guardar → verificar que la IA usa el nuevo valor.
4. Toggle permisos → verificar respuestas 403 en /api/send o /api/command.
5. Logs en vivo por WS; stats por WS cada 5 s.
6. Tema claro/oscuro.

## 26. Vibe automatica tipo Meta IA (adaptacion al chat)

Fecha: 2026-12-09

### Idea

Que PixelBot se adapte sola a la conversacion como lo hace Meta IA: en vez de responder con el
tono fijo del systemPrompt todo el tiempo, detecta la vibe del momento (serio / broma / duro) y
le manda al modelo una linea de sistema nueva al momento de responder.

### Decision

- Nuevo `utils/vibe.js`: `detectVibe({ question, history })` escanea el mensaje actual y el
  historial reciente (ultimos 6 turnos) con keywords de tema serio (`SERIOUS_KEYWORDS`) y de
  broma (`JOKE_KEYWORDS`), mas `hasInsultIntent` para la vibe `duro`.
- Prioridad: insulto/carrilla -> `duro`; broma -> `broma`; tema serio -> `serio`. Si no hay senales,
  no se inyecta linea (el prompt base manda).
- `commands/ia.js`: la linea `toneLine` estatica se reemplaza por `vibeLine` (detectada en caliente
  con `detectVibe({ question: combined, history })`); si no hay vibe, cae al toneLine de respaldo.
- `config.ai.vibe.enabled` (true por defecto) para poder apagar el modo automatico sin tocar nada.

### Archivos

Nuevos: `utils/vibe.js`, `test/vibe.test.mjs`.

Modificados: `config.js`, `commands/ia.js`, `PLAN.md`.

### Prueba

1. `npm test` -> 22 tests pasan (5 nuevos de `detectVibe`: serio, broma, duro, neutro y desde historial).
2. `@pixelbot me robaron el celular y necesito ayuda` -> prompt pasa a modo SERIO.
3. `jajaja que chévere` -> prompt pasa a modo BROMA.
4. `eres un inutil` -> prompt pasa a modo DURO (carrilla).

## 27. Reset de memoria de IA a fábrica

Fecha: 2026-12-09

### Idea

Limpiar toda la memoria de la IA (historial de chats contaminado) y dejar el bot en estado de
"fábrica", pero sin perder el dato de que el creador es Alex.

### Decisión

- `utils/memory.js`: nuevos `clearChatHistory()` (DELETE en `chat_history`) y `resetMemory()`
  (borra historial + resetea evil/paused + re-apunta el creador a `config.ai.creatorName` /
  `creatorJids`).
- `scripts/reset-memory.mjs` + npm script `reset:memory` -> ejecuta el reset.
- Creador final: Alex (`1234567890@s.whatsapp.net`), rol `creador/owner del bot`.

### Archivos

Nuevos: `scripts/reset-memory.mjs`, `test/memory.test.mjs`.

Modificados: `utils/memory.js`, `PLAN.md`, `package.json`.

### Prueba

1. `npm run reset:memory` -> borra historial (`cleared.deleted`) y resetea creator/evil/paused.
2. `npm test` -> 24 tests pasan (2 nuevos de memory: `clearChatHistory` y `resetMemory`).


## 28. Quitar inyección de vibe y saludos canned

Fecha: 2026-12-09

### Problema

Después de reiniciar memoria, un `hola` seguía produciendo variantes repetidas como «¿Qué onda?»,
«¿Qué tal?», «¿Qué se arma hoy?» o «¿Todo bien o qué show?». No era una frase fija en el router:
venía del prompt base + inyección de vibe + ejemplos recientes. Con solo borrar `chat_history`,
el modelo volvía a elegir la misma apertura social.

### Decisión

- `commands/ia.js`: retirados `detectVibe`, `vibeLine` y sus instrucciones inyectadas.
- `config.js`: quitado `que onda` de las muletillas sugeridas; mantener adaptación natural al mensaje.
- Prompt explícito: no inventar contexto, no usar tono/apertura/fórmula fija y no usar aperturas canned.
- Salvaguarda `avoidCannedGreeting`: en saludos simples (`hola`, `buenas`, etc.), si el modelo
  intenta abrir con variantes de qué onda / qué tal / qué show / todo bien / qué se arma,
  se reemplaza la respuesta por `Hola.`. Las respuestas naturales y mensajes no triviales no se tocan.
- `scripts/reset-memory.mjs`: `npm run reset:memory` ahora limpia historial + estilo aprendido.
- `resetStyleProfile`: corregido llamado a `save` inexistente; borra memorias, preferencias,
  snapshots, stats y `style_profile` legado.
- Restaurados módulos referenciados que faltaban en el checkout: `utils/emoji.js`, `utils/pctools.js`.
- `detectVibe` permanece como utilidad aislada con sus pruebas, pero ya no está conectada al bot;
  nuevo `test/canned-greeting.test.mjs` con respuestas reales observadas.

### Verificación

- `npm test` pasa.
- Las variantes reales observadas (`¿Qué onda, Alex! ¿Qué se arma hoy o qué?`,
  `¿Qué tal, Alex? ¿Todo bien o qué show?`, etc.) se reducen a `Hola.` para saludo simple.
- `.ia` real con `hola` respondió `Hola` (sin apertura canned); la salvaguarda se prueba por separado
  contra las salidas canned observadas.

## 29. Modo camaleón total + anti-repetición

Fecha: 2026-12-10

### Problema

Al reiniciar, un `hola` seguía generando variantes canned. La causa no era una frase fija del router:

- las respuestas canned del propio bot quedaban en `chat_history` y el modelo las copiaba;
- el prompt base fijo empujaba un personaje (mexicano, picante) en vez de espejar el chat;
- el filtro anterior solo cubría saludos simples y reemplazaba todo por `Hola.`, otra respuesta fija.

Alex pidió personalidad camaleón: que se adapte y adopte el registro del grupo, no un personaje canned.

### Decisión

- `config.js`: el prompt base pasa a identidad mínima + modo camaleón; el tono real sale del chat.
- Nuevo `utils/persona.js`:
  - `buildPersonaPrompt`: inyecta modo camaleón + vibe (serio/broma/duro) con instrucciones abstractas, sin ejemplos canned.
  - `isCannedReply` / `stripCannedOpening`: detectan y recortan aperturas recicladas solo si abren la respuesta.
  - `finalizeReply`: si el modelo abre con una canned en un saludo, la cambia por un espejo natural del saludo del usuario (`hola` → `hola`, `qué tal` → `qué tal`) y evita repetir el saludo anterior.
  - `stripSpeakerPrefix` compartido.
- `utils/style.js`: métricas del registro del chat en `kv:style_metrics` (largo, minúsculas, emojis, risas, exclamaciones, preguntas); `getStylePrompt` ahora describe ese registro real. Se corrigió el typo `reformance_score` y el perfil de emojis.
- `commands/ia.js`: el historial que va al modelo filtra respuestas assistant canned; se usa `buildPersonaPrompt` y `finalizeReply`; se quitó el doble aprendizaje de estilo (ya lo hace `index.js`).
- `utils/vibe.js`: se reutiliza solo para etiqueta de tono; no inyecta frases de ejemplo.

### Archivos

Nuevos: `utils/persona.js`, `test/persona.test.mjs`.
Modificados: `config.js`, `commands/ia.js`, `utils/style.js`, `test/canned-greeting.test.mjs`, `PLAN.md`.

### Verificación

- `npm test` → 35 tests pasan.
- `finalizeReply("¿Qué tal, Alex? ¿Todo bien o qué show?", {question:"hola"})` → `hola`.
- `finalizeReply("¿Qué tal estuvo la reunión de ayer?", {question:"hola"})` no se toca (no es canned).
- `finalizeReply("¿Qué onda? pásame el sticker", ...)` → `pásame el sticker`.

## 30. Responder solo por mención + reacciones corruptas

Fecha: 2026-12-10

### Problema

Después del modo camaleón, en el grupo el bot contestaba mensajes donde nadie lo mencionaba, incluso stickers o mensajes vacíos. Además la reacción de "listo" salía como letras raras en vez de un check.

### Causa

- `utils/commands.js` (`classifyMessage`): si no había mención ni prefijo, mandaba **todo** a `ia` cuando `canRespond` era verdadero. Como hay `onlyGroupJid`, eso significaba responder cada mensaje del grupo.
- `utils/commands.js` tenía mojibake en las constantes de reacción (UTF-8 leído como Latin-1), así que WhatsApp mostraba basura. También había acentos corruptos en comentarios y regex.

### Decisión

- `classifyMessage`: sin mención (`@pixelbot`) ni prefijo de comando devuelve `null`; la charla normal no despierta a la IA. Los comandos con prefijo y las menciones siguen igual.
- Constantes de reacción corregidas a `⏳` / `✅` / `❌` y limpiados los acentos mojibake del archivo.
- Nuevo `test/encoding.test.mjs`: falla si vuelve a aparecer mojibake (U+00C3/U+00C2/U+00E2 en secuencias corruptas o U+FFFD) en fuentes.
- `test/commands.test.mjs`: pruebas de `classifyMessage` (charla sin mención = `null`, mención = `ia`, `.ss` sin mención = `ss`).

### Archivos

Modificados: `utils/commands.js`, `test/commands.test.mjs`, `PLAN.md`.
Nuevos: `test/encoding.test.mjs`.

### Verificación

- `npm test` → 39 tests pasan.
- `classifyMessage(sock, {texto: 'hola'}, 'hola')` → `null`.
- `classifyMessage(sock, {texto: '@pixelbot hola'}, '@pixelbot hola')` → `{ name: 'ia' }`.
- Reacciones enviadas como `✅`/`❌` (ya no como texto mojibake).

## 31. Responder también al citar un mensaje del bot

Fecha: 2026-12-10

### Decisión

- `utils/ai.js` (`detectAiTrigger`): además de la mención (`@pixelbot`), un mensaje que **cita** (swipe reply) un mensaje enviado por el bot cuenta como dirigido a él, siempre que traiga texto.
- Detección: `contextInfo.participant` comparado con los JIDs propios (`sock.user`), con respaldo por id en el registro de `outgoing` para mensajes recién enviados.
- El trigger expone `viaMention` / `viaQuote`. Las herramientas de PC y acciones restringidas solo se habilitan con mención directa (`viaMention`), no por cita.
- Citar el mensaje de otra persona, o citar al bot con un sticker sin texto, no dispara nada. La charla normal sigue ignorada.

### Archivos

Modificados: `utils/ai.js`, `commands/ia.js`, `PLAN.md`.
Nuevos: `test/trigger.test.mjs`.

### Verificación

- `npm test` → 45 tests pasan.
- Cita a mensaje del bot + `"y eso?"` → `{ question: 'y eso?', viaQuote: true }`.
- Cita a mensaje de otro usuario → `null`.
- Sin mención ni cita → `null`.

## 32. Segunda personalidad: modo malvado con `.onEvil` / `.offEvil`

Fecha: 2026-12-10

### Pedido

Reutilizar `.onEvil` para darle a PixelBot una segunda personalidad general: pesada, insultante y
con vibra de grupo de amigos privado que se lleva pesado. Debe ser estilo meta-IA, consciente de que
es un bot. Solo se activa con `.onEvil` y se desactiva con `.offEvil`, que devuelve la personalidad
normal.

### Decisión

- El flag `evil` queda como ÚNICA fuente de verdad del modo malvado. Se elimina el flag separado
  `heavyPersonality`, que había quedado a medias entre el trato al creador y la personalidad pesada.
- Nuevo `utils/evil.js`:
  - `EVIL_PERSONALITY_PROMPT`: personalidad malvada, cínica, burlona y meta-IA; trata a todos igual
    de pesado (incluido el creador), usa el contexto real del chat, contraataca con ingenio y prohíbe
    sermones, disculpas y tono de asistente.
  - Prohíbe explícitamente saludar formal y abrir con cortesías: cada respuesta abre con burla,
    insulto o "papiada con factos" (errores, ridículos, apodos y mensajes reales del contexto).
  - Nivel de pesadez máximo, con remates cortos y asesinos (máximo 2 frases: "si lo puedes decir en
    8 palabras, no uses 20") y emojis de burla (☠️💀🤡😂😭🔥🙄😹👏💅🫵🗿).
  - Prohíbe cerrar con risas repetidas (`jajaja`, `jejeje`, etc.); el remate va con frase seca + emojis.
  - `stripTrailingLaughs` / `decorateEvilReply`: quitan la risa final (aunque venga antes de un emoji) y
    garantizan al menos dos emojis en la respuesta evil, evitando repetir los del mensaje anterior.
  - Límites duros: sin slurs, discriminación por rasgos protegidos, amenazas reales, acoso, doxxing
    ni contenido sexual. La carrilla apunta a acciones, dichos, errores y situaciones.
  - Si alguien está realmente mal o hay una emergencia, el bot baja el modo evil solo en esa
    respuesta.
  - `buildEvilPersonalityPrompt({ creatorName, bullyTarget })` agrega el detalle del creador sin
    darle trato especial y el objetivo preferido de las burlas (`ai.evilBullyTarget`, por defecto
    `Francisco`, con sus variantes Pacho/Pancho/Cisco/Don Francisco).
- `config.js`: nueva opción `ai.evilBullyTarget` para cambiar o vaciar el objetivo preferido.
- `commands/ia.js`: el prompt solo inyecta la personalidad malvada cuando `getEvilMode()` es
  verdadero. Se coloca antes de `safetyLine` para que mande sobre el modo camaleón.
- `utils/persona.js` (`finalizeReply`): en modo evil nunca espeja saludos formales ni devuelve un
  saludo puro; si el modelo contesta con una cortesía reciclada, la respuesta se descarta.
- `commands/onevil.js` y `commands/offevil.js`: siguen siendo `ai: false` (solo creador, ni admins
  ni la propia IA) y ahora activan/desactivan la personalidad completa.
- `commands/help.js`, `README.md` y `PLAN.md` actualizados con el nombre "modo malvado".

### Archivos

Nuevos: `utils/evil.js`, `test/evil.test.mjs`.
Modificados: `config.js`, `utils/memory.js`, `utils/persona.js`, `commands/ia.js`,
`commands/onevil.js`, `commands/offevil.js`, `commands/help.js`, `README.md`, `PLAN.md`.

### Verificación

- `npm test` → 53 tests pasan.
- `.onEvil` desde el creador → bot pesado, insultón, burlón y meta-IA; abre con burla/facto, nunca
  con saludo formal, y remata con emoji sin cerrar en "jajaja".
- Francisco (o sus variantes) recibe más carrilla que el resto cuando aparece en el chat.
- `.onEvil` desde otro número, aunque sea admin → aviso y nada cambia.
- `.offEvil` desde el creador → vuelve la personalidad normal (camaleón, sin insultos pesados).
- Reiniciar el bot → el modo malvado sigue como estaba.
- La IA no puede activar ni apagar el modo por su cuenta (no está en sus herramientas).

## 33. `.ss` no bajaba de peso en videos largos y pesados

Fecha: 2026-12-10

### Problema

En videos de 20-30 s con mucho movimiento, `.ss` respondía «No pude reducir el sticker al limite
de peso de WhatsApp» (`STICKER_TOO_BIG`) aunque bajando un poco los FPS sí cabía.

### Causa

- La escalera de FPS de respaldo era solo `[fps, 20, 15]`. En un video de 30 s el FPS inicial ya es
  15, así que no había ningún escalón por debajo: si no cabía a 15 fps, se rendía.
- El bucle de ajuste tenía un tope de 5 intentos, justo los escalones de resolución necesarios para
  llegar de 512 a 256 px, así que podía agotarse antes de probar la resolución mínima.

### Decisión

- La escalera de FPS baja hasta 8 fps: `24 -> 20 -> 15 -> 12 -> 10 -> 8` (`MIN_FALLBACK_FPS`).
- La escalera de resolución agrega 224 y 192 px como último recurso:
  `512, 448, 384, 320, 288, 256, 224, 192`.
- El tope de intentos pasa a `RESOLUTIONS.length + 2` (10).
- Se mantiene la preferencia del diseño: primero bajar resolución/calidad y solo al final FPS,
  con el audio completo.
- Cada intento que no cabe deja una línea en consola (`[SS] no cabe: fps=... resolucion=...
  calidad=... peso=... bytes`) para poder diagnosticar sin adivinar.

### Archivos

Modificados: `utils/soundsticker.js`, `PLAN.md`.

### Verificación

- Reproducido con mandelbrot 30 s (contenido de altísima entropía): antes `STICKER_TOO_BIG`.
- Videos sintéticos extremos de 30 s (vida celular y ruido puro): antes fallaban; ahora caben
  (811 146 bytes a 8 fps/192 px y 908 618 bytes a 10 fps/192 px).
- Video real 720p (Big Buck Bunny, 30 s): cabe en 14 s de proceso a 15 fps/192 px/calidad 15.
- `npm test` pasa (53 pruebas).





## Generación de imágenes con IA (Pollinations.ai)
- Nuevo comando .img <descripción> en commands/img.js.
- Traducción/mejora del prompt al inglés con Gemini si está disponible.
- Descarga binaria desde Pollinations.ai con timeout de 30s.
- Soporte de sticker si se incluye 'sticker/stiker'.
- Integración NL: herramienta generar_imagen en commands/ia.js (buildTools + respondWithTools).
- Documentado en commands/help.js.


## 34. "@pixelbot animao <link>" respondia "ss <link>" en vez de mandar el sticker

Fecha: 2026-12-11

### Problema

Al escribir "@pixelbot animao <enlace>" el bot devolvia el texto "ss <enlace>" en vez del sticker
animado. Lo mismo con variantes mal escritas o sin tilde de "animar" ("animame", "anima este
video", "animao").

### Causa

- `utils/intent.js` solo reconocia las formas exactas `animad[oa]`, `animaci[oó]n` y `movimiento`.
  "animao", "animame" o "anima" no contaban como intencion de sticker.
- Sin intencion de sticker ni palabra de descarga, `routeMediaCommand` devolvia `null` y el mensaje
  caia en la IA.
- La guia del prompt decia literalmente "sticker desde video/enlace -> ss <link>", asi que el modelo
  a veces copiaba esa sintaxis como respuesta de texto en vez de llamar la herramienta.

### Decision

- `utils/intent.js`: cualquier forma de `anim*` cuenta como pedido de animacion. Si el texto habla
  de un "video" se exige ademas un verbo de conversion (`hazlo`, `conviertelo`, `anima este video`,
  `pasalo`...), para que "un video animado" o "mandame el video animado" sigan siendo el video.
- `commands/ia.js`: red de seguridad `echoedCommand`. Si el modelo no llamo ninguna herramienta y
  su respuesta es solo un comando conocido con un enlace ("ss https://..."), se ejecuta el comando
  y se responde "Listo.".
- La guia del prompt ya no muestra la sintaxis "ss <link>": indica llamar la herramienta y prohibe
  responder escribiendo el comando o el enlace.

### Archivos

Modificados: `utils/intent.js`, `commands/ia.js`, `test/intent.test.mjs`,
`test/commands.test.mjs`, `PLAN.md`.

### Verificacion

- `npm test` -> 59 tests pasan.
- `hasStickerIntent('animao https://vt.tiktok.com/...')` -> `true`.
- `routeMediaCommand('animao <TikTok>', '')` -> `{ name: 'ss', args: [enlace] }`.
- "Un video animado" y "mandame el video animado" siguen sin contar como sticker.

## 35. `.ss` optimiza videos que repiten el mismo tramo en bucle

Fecha: 2026-12-11

### Problema

Muchos videos (sobre todo de TikTok/YouTube) son el mismo fragmento repetido varias veces mientras
el audio sigue. `.ss` codificaba todas las repeticiones: gastaba peso, obligaba a bajar la calidad y,
si el video no cabia, recortaba a 30 s tambien el audio. El sticker de WhatsApp se repite solo, asi
que las copias extra del video no aportan nada.

### Decision

- `utils/loopdetect.js` analiza el video con fotogramas de 48x48 en grises (2-12 fps segun la
  duracion, maximo ~2400 fotogramas) y busca el tramo final que se repite:
  - prefiltro rapido con un hash perceptual de 256 bits;
  - confirmacion pixel a pixel del tramo y del empalme para no recortar por casualidad;
  - se exigen al menos dos ciclos completos, un ahorro de 0.8 s / 15% y movimiento real en el
    video (un video congelado no se toca).
- `.ss` codifica solo la intro + un ciclo repetido y **conserva el audio completo**. Si hay intro,
  se mantiene para que el audio siga sincronizado desde el primer segundo.
- El respaldo de 30 s ahora recorta solo el video (que se repite solo); el audio no se vuelve a
  codificar ni se recorta. La codificacion del audio arranca con el bitrate que ya cabe
  (`audioBitrateAttempts`) en vez de probar 64 kbps y bajar uno por uno.
- Solo si el audio dura mas de ~643 s (lo maximo que cabe en 1 MB a 12 kbps) se recorta el audio.
- Se puede apagar con `soundSticker.loopTrim: false` en `config.js`. Cualquier fallo del analisis
  deja el comportamiento anterior (video completo) y el comando sigue funcionando.
- Tambien aplica al sticker animado sin sonido que genera `.tiktok sticker`.

### Archivos

Nuevos: `utils/loopdetect.js`, `test/loopdetect.test.mjs`.
Modificados: `utils/soundsticker.js`, `config.js`, `README.md`, `PLAN.md`.

### Verificacion

- `npm test` -> 76 tests pasan (7 nuevos de deteccion de bucles).
- Video de 12 s con un clip de 4 s repetido 3 veces -> se codifica a 4 s; el sticker sube a
  512 px/calidad 49 (671 020 bytes) y el audio sigue con sus 12 s completos.
- Video de 14 s con intro de 2 s + clip de 4 s x3 -> se codifica a 6 s (intro + un ciclo).
- Videos sin bucle (movimiento continuo), congelados o con ahorro menor al 15% -> no se recortan.
- Video de 120 s con un clip de 3 s repetido 40 veces -> se codifica a 3 s en ~0.8 s de analisis.

## 36. `.ss`: sub-ciclos, duración completa y marcas de reloj

Fecha: 2026-12-11 (aproximada)

La fecha es aproximada: se tomó de la tabla que este mismo cambio retiró del
`README.md`, y `PLAN.md` no documenta estos tres cambios por separado, así que
no se puede confirmar de forma independiente.

### Problema

Tres límites de `.ss` que no se podían resolver desde el comando: cuerpos que
repiten su propio ciclo aunque el video no tenga un bucle global, videos largos
donde el usuario quería forzar la duración completa aun a costa de la calidad, y
marcas de tiempo escritas como reloj que se confundían con un rango de segundos.

### Decisión

- **Sub-ciclos.** Si el bucle global no aparece pero el cuerpo del personaje
  repite su ciclo (aunque cambien la boca, el lip-sync o el texto), se codifica
  solo ese sub-ciclo y el audio se conserva completo. La detección vive en
  `utils/loopdetect.js` (sub-bucle que ignora boca y subtítulos) y se documenta
  en `config.js` bajo `soundSticker`.
- **Duración completa.** `-c`, `completo`, `completa`, `entero` o `entera`
  activan `prioritizeDuration` y priorizan conservar la duración completa aunque
  baje mucho la calidad. La palabra se quita del texto para que no termine siendo
  el nombre del sticker (`utils/stickerargs.js`).
- **La IA lo expone.** La herramienta `ss` de la IA acepta el parámetro `completo`
  (y `priorizar_duracion`) y lo traduce a `-c` (`stickerToolArgs`), además de
  `inicio` y `fin`.
- **Marcas de reloj.** `clockSeconds()` (`utils/timewindow.js`) interpreta `m:ss`
  (`1:59` = 119 s) y `h:mm:ss` (`1:02:03` = 3723 s) y devuelve `null` en los
  inválidos (`1:75`). `expandClocks()` convierte esas marcas a segundos dentro de
  frases naturales. En el comando, los dos puntos también sirven de separador de
  rango (`.ss 10:20` = del 10 al 20).

### Archivos

- Sub-ciclos: `utils/loopdetect.js`, `config.js`, `commands/ss.js`.
- Duración completa: `utils/stickerargs.js`, `commands/ia.js`.
- Marcas de reloj: `utils/timewindow.js`, `utils/stickerargs.js`.

### Verificación

- `test/stickerargs.test.mjs`: `completo`/`entero` activan el modo sin volverse
  nombre; `stickerToolArgs({ inicio: 15, fin: '1:59', completo: true })` termina
  en `15 119 -c`.
- `test/timewindow.test.mjs`: `clockSeconds('1:59')` -> 119, `('10:20')` -> 620,
  `('1:02:03')` -> 3723, `('1:75')` -> null.
- `test/aitools.test.mjs`: la herramienta `ss` expone `completo` en su esquema.

## 37. `.qr` con diseños modernos, logo y sticker

Fecha: 2026-12-14

### Problema

`.qr` generaba un PNG plano con corrección de errores `M`, sin estilos, sin
logo y sin forma de pedir un sticker. Además no aprovechaba las imágenes que el
usuario ya podía adjuntar o citar.

### Decisión

- **SVG puro + sharp.** `utils/qr-styler.js` obtiene la matriz con
  `QRCode.create(texto, { errorCorrectionLevel: 'H' })`, arma el SVG a mano y lo
  rasteriza a PNG de 800x800 con `sharp`. No se instala `canvas` ni ningún
  binario nativo nuevo.
- **Estilos.** `--ig`/`--insta` (degradado de Instagram, módulos y finder
  patterns redondeados), `--liquid` (módulos unidos a sus vecinos con gotas
  continuas y degradado cálido), `--degradado` (puntos circulares con degradado
  naranja a azul), `--circular` (contorno circular, puntos decorativos fuera de
  la matriz y degradado radial) y `--foto` (imagen de fondo con módulos en puntos
  blancos y negros contrastados). Sin flag se usa el diseño limpio por defecto.
- **Flags en cualquier posición.** `parseQrArgs()` separa los flags del texto,
  acepta `--sticker` o la palabra `sticker` al principio/final y detecta URLs de
  Instagram, YouTube, TikTok y Spotify para aplicar su paleta cuando no se pidió
  un estilo explícito.
- **Logo central.** Si hay una imagen adjunta/citada (salvo en `--foto`), se
  recorta en círculo o cuadrado redondeado con `sharp` y se superpone al centro
  con fondo blanco. El área total nunca pasa del 22% del QR.
- **Foto de fondo.** `--foto` usa la imagen adjunta/citada; si no hay, intenta la
  foto de perfil de WhatsApp del remitente y, si tampoco existe, cae al diseño
  normal.
- **Sticker.** Con `--sticker` (o la palabra `sticker`) el PNG se convierte a
  WebP con `createStickerMedia()` antes de enviarse.

### Archivos

- Nuevos: `utils/qr-styler.js`, `test/qr-styler.test.mjs`.
- Modificados: `commands/qr.js`, `commands/help.js`, `README.md`, `PLAN.md`.

### Verificación

- `npm test` -> 211 tests pasan (12 nuevos de QR: parseo de flags, plataformas,
  paletas, matriz, SVG por estilo, área del logo y render PNG 800x800 con logo y
  foto de fondo).
- La matriz conserva la quiet zone de 4 módulos y los tres finder patterns se
  dibujan aparte, con anillo y centro estándar, para que el escáner los
  reconozca en todos los estilos.

> Nota: la Fase 38 reemplazó estas tarjetas por el esquema full-bleed, subió la
> corrección de errores a `Q`, cambió la salida a 900x900, redujo la quiet zone a
> 2.5 módulos y el área máxima del logo al 20%.

## 38. `.qr` full-bleed, seguro para escaneo y con nueve estilos nuevos

Fecha: 2026-12-14

### Problema

Los estilos de `.qr` vivían dentro de tarjetas pequeñas: la matriz perdía área
visible y las decoraciones competían con los módulos. Además el diseño clásico
era plano y la corrección `H` limitaba la capacidad.

### Decisión

- **Clásico renovado.** Lienzo blanco, fondo interno `#EBF0F5`, marco exterior
  `#243442` con `rx="8"` y módulos conectados con uniones redondas del mismo
  azul noche.
- **Escaneabilidad.** Corrección `Q`, matriz centrada al 76% lineal del lienzo
  (~58% del área) y panel claro que aísla el QR de las decoraciones.
- **Nueve estilos.** `hexagono`, `visor`, `cyber`, `oro`, `punteado`, `mancha`,
  `sombra`, `tech` y `bicolor`, con composiciones SVG propias.
- **Ojos protegidos.** Las máscaras de margen y `finderSafeClip` (evenodd)
  impiden que las líneas láser o decorativas toquen los tres patrones de
  búsqueda.
- **Migración.** Los 13 estilos anteriores pasan al mismo esquema full-bleed
  conservando su identidad visual.

### Archivos

- `utils/qr-styler.js`, `test/qr-styler.test.mjs`, `commands/qr.js`,
  `commands/help.js`, `README.md`.

### Verificación

- `npm test` -> 238 tests pasan.
- Cada estilo full-bleed conserva los tres ojos y la matriz ocupa entre 55% y
  65% del área visible.

## 39. `.write`: estilos Brat, Auto-Fit y emojis a color

Fecha: 2026-12-14

Versión: 3.7.0

### Problema

`.write` solo dibujaba texto negro sobre fondo blanco con un layout pensado para
una única estética. Faltaban estilos, un ajuste de tamaño que sirviera tanto para
palabras cortas como para frases largas y un render de emojis que conservara el
color. Este cambio reemplaza el comportamiento descrito en la Fase 3.

### Decisión

- **Seis estilos.** `1` blanco, `2` verde `#8ACE00`, `3` remix espejado, `4`
  tachado con garabato, `5` sweat (`#0095F6` + `#FF1E1E`) y `6` colores animado
  en WebP.
- **Parseo.** Número o alias, con `--` opcional y estilo 1 por defecto. Si solo
  mandan el estilo se pide el texto; `.write`, `--help` o `ayuda` muestran el
  menú de instrucciones.
- **Auto-Fit.** De `210px` a `26px` en pasos de `2px`, padding de `28px`,
  envoltura por palabras y bloque centrado verticalmente. Las líneas intermedias
  con 2+ palabras se justifican; la última y las de una sola palabra se centran.
- **Tipografía.** `Arial, Helvetica, Liberation Sans, sans-serif` con
  `font-weight="500"`, sin compresión horizontal ni desenfoque. Se respeta el
  texto tal como lo escribe el usuario.
- **Emojis.** Se segmentan por grafema y se insertan como `<image>` PNG dentro
  del SVG. Se intenta Twemoji por codepoint con caché en memoria y, si no hay
  red, se usa la fuente de emojis a color del sistema.
- **Animación.** El estilo 6 genera cinco frames y los une con `ffmpeg` a 5 fps
  (`-loop 0`), con escalera de calidad y límite de 500 KB.

### Archivos

- `commands/write.js`, `utils/emoji.js`, `config.js`, `commands/help.js`,
  `README.md`, `test/write.test.mjs` y `assets/write-styles/`.

### Verificación

- `npm test` -> 261 tests pasan.
- Las previsualizaciones de los seis estilos quedaron en
  `assets/write-styles/`.