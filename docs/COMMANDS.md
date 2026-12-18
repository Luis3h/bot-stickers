# Comandos

Todo se escribe con el prefijo `.` en el chat. La IA se despierta mencionando **@pixelbot**. Dentro de WhatsApp, `.help` muestra esta misma lista.

- Los alias valen igual que el comando principal (`.tomp3` = `.mp3`).
- Algunos comandos son solo para el **creador** o para **admins del grupo**; se indica en cada sección.
- Para los comandos que citan un mensaje (responder con el comando a un sticker, audio o video), responde al mensaje con el comando.

## Stickers y edición

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.s [-n]` | Sticker estático desde la imagen o video adjunto/citado. En capturas de pantalla recorta la zona del sticker; `-n` convierte la imagen completa. | Envía una foto con `.s` |
| `.ss [-c] [inicio [fin]] [nombre]` | Sticker animado con sonido desde video o enlace; una foto de Pinterest/X se convierte en sticker estático. Rangos y modo completo: [detalles](ss.md). | `.ss https://vt.tiktok.com/ZSGmCBK96/` |
| `.fotoaudio` | Crea un video con la foto adjunta y el audio citado (o al revés). | Foto + audio citado con `.fotoaudio` |
| `.write [estilo] <texto>` | Sticker Brat de texto en 6 estilos (`1`-`6` o nombre), con emojis. | `.write 2 Hola PixelBot` |
| `.img <descripción>` | Imagen generada con IA (Pollinations.ai); agrega `sticker` para enviarla como sticker. | `.img un gato astronauta` |

Ejemplo de `.s` con una captura de pantalla:

```
.s        detecta y recorta la zona del sticker
.s -n     convierte la captura completa
```

Ejemplo de `.ss` con recorte:

```
.ss 10 20        del segundo 10 al 20
.ss 10           del segundo 10 al final
.ss -c           prioriza la duración completa
```

## Stickers guardados

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.save <nombre>` | Guarda el sticker citado con ese nombre. | Responde a un sticker: `.save humor` |
| `.get <nombre>` | Envía un sticker guardado. | `.get humor` |
| `.list` | Lista los stickers guardados. | `.list` |
| `.del <nombre>` | Borra un sticker guardado. | `.del humor` |

## Audio y voz

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.yt <nombre o link>` | Busca en YouTube Music y muestra la tarjeta; responde `sí` para descargar el MP3. | `.yt bad bunny` |
| `.tts <texto>` | Texto a nota de voz (o lee el citado); `voz=<id>` cambia la voz. | `.tts hola mundo` |
| `.mp3 [nombre]` | Extrae el audio de un video, sticker con sonido o audio a MP3 de 192 kbps (alias `.tomp3`, `.extractaudio`). | Responde a un video con `.mp3` |
| `.audio <efectos>` | Aplica efectos al audio o video y lo devuelve como nota de voz (alias `.fx`, `.voice`). | `.audio robot` |

## Descargas

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.youtube <enlace>` | Descarga el video de YouTube con sonido. | `.youtube https://youtu.be/...` |
| `.tiktok <enlace> [sticker]` | Descarga el video de TikTok, o sticker animado con `sticker`. | `.tiktok https://vt.tiktok.com/... sticker` |
| `.dl <enlace> [documento]` | Descarga y envía el medio tal cual (video, audio o imágenes) de YouTube, TikTok, Pinterest, Facebook, X o Instagram. `documento` fuerza el envío como archivo. | `.dl https://x.com/.../status/...` |

Qué entrega cada plataforma:

- **YouTube, TikTok, Facebook e Instagram:** video (en carruseles de Instagram solo los slides de video; las imágenes estáticas no se entregan).
- **Pinterest:** video, o imagen del pin si yt-dlp pide cookies. Un pin de video que pida login no se confunde con su miniatura.
- **X:** video, o hasta 5 fotos del tweet vía FxEmbed, sin cookies ni cuenta.

## Administración y moderación

Solo para admins del grupo: `add`, `kick` y `promote` (además PixelBot debe ser admin). Solo el creador: `onEvil`, `offEvil`. Solo el creador o admins: `setrules`.

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.add <número o @persona>` | Agrega a alguien al grupo. | `.add 573001112233` |
| `.kick @persona` | Expulsa a un miembro. | `.kick @persona` |
| `.promote @persona` | Da admin a un miembro. | `.promote @persona` |
| `.rules` | Muestra las reglas del grupo. | `.rules` |
| `.setrules <texto>` | Cambia las reglas. | `.setrules Respeto ante todo` |
| `.bienvenida [@persona]` | Muestra cómo se ve la bienvenida del grupo. | `.bienvenida @persona` |
| `.onEvil` | Activa el modo malvado (solo el creador). | `.onEvil` |
| `.offEvil` | Desactiva el modo malvado (solo el creador). | `.offEvil` |

`add`, `kick` y `promote` también se pueden pedir hablando a `@pixelbot`; la acción pide confirmación con `sí` / `no`.

## Utilidades del grupo

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `.poll <pregunta> \| <opción> \| <opción>` | Crea una encuesta nativa (2 a 12 opciones). | `.poll ¿Qué jugamos? \| fútbol \| cartas` |
| `.cerrarpoll [id]` | Cierra la última encuesta abierta (o la indicada) y publica resultados. | `.cerrarpoll` |
| `.clima [ciudad]` | Clima actual con Open-Meteo (por defecto Bogotá). | `.clima Medellín` |
| `.traducir <idioma> <texto>` | Traduce a es/en/pt/fr/it; también responde a un mensaje. | `.traducir en hola mundo` |
| `.qr [estilo] [sticker] [--titulo "TEXTO"] <texto>` | Genera un QR clásico o con uno de los 22 estilos; acepta logo o fondo citado. | `.qr neon Hola` |
| `.afk [motivo]` | Te marca AFK y avisa si te mencionan; `.afk off` lo quita. | `.afk almorzando` |
| `.ship @uno @dos` | Compatibilidad random entre dos personas. | `.ship @ana @luis` |
| `.ruleta [reto]` | Elige a alguien del grupo al azar con un reto. | `.ruleta bailar` |
| `.help` | Muestra la lista completa de comandos. | `.help` |

## IA y control

| Comando | Qué hace | Ejemplo |
|---------|----------|---------|
| `@pixelbot <mensaje>` | IA que se adapta al chat, recuerda contexto y usa las herramientas del bot. | `@pixelbot hazme un resumen` |
| `.ia <mensaje>` | La misma IA, invocada como comando. | `.ia cuéntame un chiste` |
| *buscar* | Pídele que busque en internet datos recientes. | `@pixelbot busca el precio del dólar hoy` |
| `.pausa` / `.reanuda` | Pausa o reanuda al bot (solo el creador). | `.pausa` |
| `.estilo` | Muestra lo que la IA aprendió de cómo hablan en el chat (solo el creador). | `.estilo` |
| `.reset` | Reinicia el estilo aprendido por la IA (solo el creador). | `.reset` |

La IA también puede reenviar mensajes, votar en encuestas y, cuando el creador la menciona directamente, usar herramientas de PC limitadas al proyecto.

## Estilos de `.qr`

23 estilos: el clásico con marco azul noche y 22 diseños full-bleed (Instagram, neón, circular, líquido, degradado, foto, azul, verde, insignia, memphis, 3D, app, mosaico, hexágonos, visor, cyber, oro, punteado, mancha, sombra, tech y bicolor).

![Showcase de los 23 estilos de .qr](../assets/qr-styles-showcase.png)

## Estilos de `.write`

6 estilos Brat para stickers de texto. Se elige por número o nombre y el texto va después.

<table>
  <tr>
    <td align="center"><img src="../assets/write-styles/01-blanco.png" width="160" alt="Estilo blanco"><br><strong>1. Blanco</strong><br><code>.write 1 Hola PixelBot</code></td>
    <td align="center"><img src="../assets/write-styles/02-verde.png" width="160" alt="Estilo verde"><br><strong>2. Verde</strong><br><code>.write 2 Hola PixelBot</code></td>
    <td align="center"><img src="../assets/write-styles/03-remix.png" width="160" alt="Estilo remix"><br><strong>3. Remix</strong><br><code>.write 3 Hola PixelBot</code></td>
  </tr>
  <tr>
    <td align="center"><img src="../assets/write-styles/04-tachado.png" width="160" alt="Estilo tachado"><br><strong>4. Tachado</strong><br><code>.write 4 Hola PixelBot</code></td>
    <td align="center"><img src="../assets/write-styles/05-sweat.png" width="160" alt="Estilo sweat"><br><strong>5. Sweat</strong><br><code>.write 5 Hola PixelBot</code></td>
    <td align="center"><img src="../assets/write-styles/06-colores.webp" width="160" alt="Estilo colores animado"><br><strong>6. Colores</strong><br><code>.write 6 Hola PixelBot</code></td>
  </tr>
</table>
