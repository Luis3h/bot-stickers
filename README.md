# PixelBot

Bot personal de WhatsApp para crear stickers, descargar videos y música, y jugar con una IA en los grupos.

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.12-339933?logo=node.js&logoColor=white)
![Baileys](https://img.shields.io/badge/Baileys-7.2.3-25D366?logo=whatsapp&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-0078D4?logo=windows&logoColor=white)
![Licencia](https://img.shields.io/badge/Licencia-Propietaria-lightgrey)
![Versión](https://img.shields.io/badge/Versi%C3%B3n-3.11.0-blue)

## Índice

- [¿Qué es PixelBot?](#qué-es-pixelbot)
- [Capturas](#capturas)
- [Estilos de QR](#estilos-de-qr)
- [Estilos de write](#estilos-de-write)
- [Funciones](#funciones)
- [Instalación rápida](#instalación-rápida)
- [Comandos](#comandos)
- [Problemas comunes](#problemas-comunes)
- [Configuración](#configuración)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Créditos y contribuciones](#créditos-y-contribuciones)
- [Licencia](#licencia)

## ¿Qué es PixelBot?

PixelBot es un bot de WhatsApp hecho con Node.js y [Baileys](https://github.com/WhiskeySockets/baileys). Responde a comandos con el prefijo `.` y a la IA mencionando `@pixelbot`: stickers estáticos y animados, descargas de YouTube/TikTok/X/Instagram/Pinterest, audio y voz, encuestas, QR, clima, traducción, moderación de grupo y una IA que aprende cómo habla el chat.

Está pensado para **Windows** y se ejecuta desde PowerShell o la terminal del sistema.

## Capturas

<table>
  <tr>
    <td><img src="assets/capturas/help-menu.png" width="420" alt="Menú de comandos con .help"></td>
    <td><img src="assets/capturas/ia-respuesta.png" width="420" alt="La IA respondiendo en el grupo"></td>
  </tr>
  <tr>
    <td><img src="assets/capturas/ia-bienvenida.png" width="420" alt="La IA generando la bienvenida"></td>
    <td></td>
  </tr>
</table>

## Estilos de `.qr`

23 estilos: el clásico con marco azul noche y 22 diseños full-bleed (Instagram, neón, circular, líquido, degradado, foto, azul, verde, insignia, memphis, 3D, app, mosaico, hexágonos, visor, cyber, oro, punteado, mancha, sombra, tech y bicolor).

![Showcase de los 23 estilos de .qr](assets/qr-styles-showcase.png)

## Estilos de `.write`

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

## Funciones

| Categoría | Qué hace | Ejemplos |
|-----------|----------|----------|
| Stickers y edición | Sticker simple, animado con sonido, texto Brat, foto + audio, imágenes con IA. | `.s`, `.ss`, `.write`, `.fotoaudio`, `.img` |
| Stickers guardados | Guarda, envía, lista y borra stickers por nombre. | `.save`, `.get`, `.list`, `.del` |
| Audio y voz | YouTube Music a MP3, texto a voz, extracción de audio y efectos. | `.yt`, `.tts`, `.mp3`, `.audio` |
| Descargas | Video y audio de YouTube, TikTok, X, Instagram, Facebook y Pinterest. | `.youtube`, `.tiktok`, `.dl` |
| Administración | Agregar, expulsar, promover, reglas, bienvenida y modo malvado. | `.add`, `.kick`, `.promote`, `.rules` |
| Utilidades | Encuestas, clima, traducción, QR con estilos, AFK, ship y ruleta. | `.poll`, `.clima`, `.traducir`, `.qr` |
| IA | Chat con personalidad que aprende del grupo y usa herramientas del bot. | `@pixelbot`, `.pausa`, `.estilo` |

En capturas de pantalla, `.s` detecta la zona del sticker dentro de la interfaz y recorta solo esa región; con `.s -n` se convierte la captura completa. Si la detección no es confiable (varias regiones parecidas, foto normal, sticker con transparencia) se usa la imagen entera como antes.

El catálogo completo, con sintaxis y ejemplos, está en [docs/COMMANDS.md](docs/COMMANDS.md).

## Instalación rápida

1. Instala **Node.js 20.12 o superior**, **FFmpeg** y **yt-dlp**.
2. Clona el repositorio: `git clone https://github.com/Luis3h/bot-stickers.git` (o descarga el ZIP y descomprímelo).
3. Entra a la carpeta: `cd bot-stickers`.
4. Instala las dependencias: `npm install`.
5. Copia `.env.example` a `.env` y completa al menos `GEMINI_API_KEY`.
6. Arranca el bot: `npm start`.
7. Escanea el QR que aparece en la terminal (o en `qr.png`) desde **WhatsApp > Dispositivos vinculados > Vincular dispositivo**.

También puedes doble clic en [`scripts\install-windows.bat`](scripts/install-windows.bat), que comprueba el entorno e instala lo que falte preguntándote antes.

La guía completa (con comandos `winget`, configuración y actualización) está en [docs/INSTALL.md](docs/INSTALL.md).

## Comandos

- `.help` muestra la lista dentro de WhatsApp.
- `.` es el prefijo; `@pixelbot` despierta a la IA.
- Catálogo completo: [docs/COMMANDS.md](docs/COMMANDS.md).

## Problemas comunes

| Problema | Qué hacer |
|----------|-----------|
| No aparece el QR | Revisa que `npm start` no muestre un error antes; el QR también se guarda en `qr.png`. |
| TikTok no descarga | Actualiza yt-dlp (`yt-dlp -U`) y comprueba que esté en el `PATH`. |
| La IA no responde | Verifica `GEMINI_API_KEY` en `.env`, la cuota y que el bot no esté en pausa (`.reanuda`). |
| FFmpeg no encontrado | Instálalo y agrega su carpeta al `PATH`, o ajusta `ffmpegPath` en `config.js`. |

Guía completa de diagnóstico: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Configuración

Los secretos van en `.env` y los ajustes en `config.js`. Todo está explicado en [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Estructura del proyecto

```
bot-stickers/
├─ index.js      arranque: Baileys, SQLite, panel y despacho de mensajes
├─ config.js     ajustes del bot
├─ commands/     comandos (se registran solos)
├─ utils/        lógica compartida: media, IA, memoria, moderación...
├─ web/          panel local
├─ scripts/      instalador, respaldos y watchdog
├─ test/         pruebas
└─ docs/         instalación, comandos, configuración y problemas
```

## Créditos y contribuciones

Hecho por [Luis3h](https://github.com/Luis3h). Si encuentras un problema o tienes una idea, abre un issue o un pull request en el repositorio.

## Licencia

Propietaria: todos los derechos reservados. Consulta [LICENSE](LICENSE) para más detalles.
