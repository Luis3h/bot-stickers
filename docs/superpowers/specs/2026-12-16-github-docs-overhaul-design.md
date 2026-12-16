# Diseño: experiencia de GitHub profesional para PixelBot

**Fecha:** 2026-12-16
**Estado:** aprobado
**Autor:** Luis3h + agente

## Intención y por qué

El repositorio tiene el bot con muchas funciones, pero el README actual asume que
quien llega ya sabe de qué va el proyecto. Quien nunca vio el código no tiene un
camino claro de "qué es → qué necesita → cómo lo instalo en Windows → cómo conecto
WhatsApp → qué hago si falla".

El objetivo es que alguien nuevo pueda entrar a GitHub, entender qué hace
PixelBot, instalarlo en Windows y ponerlo a funcionar siguiendo las
instrucciones, sin ayuda de nadie.

## Objetivos

- README como portada: qué es, capturas reales, funciones, instalación rápida y
  enlaces a la documentación completa.
- Guía de instalación en Windows paso a paso, con versiones y requisitos reales.
- Catálogo completo de comandos, organizado por categorías, con ejemplos.
- Guía de solución de problemas con los fallos que de verdad ocurren.
- Instalador `scripts/install-windows.bat` que comprueba el entorno, instala
  dependencias y no esconde errores.
- Documentar la configuración (`config.js` + `.env`).

## No objetivos

- No se cambia el código del bot ni se agregan comandos.
- No se crea CI, releases ni GitHub Actions en esta ronda.
- No se reescriben los tests.
- No se toca `auth/`, `.env` real, `pixelbot.env`, `data/` ni `node_modules`.
- No se sube la versión de `package.json`: los cambios son de documentación y
  tooling, no del bot (regla de `AGENTS.md`).

## Anti-objetivos (lo que haría fallar esto aunque "funcione")

- Documentar comandos u opciones que no existan en el código.
- Un instalador que oculte errores o que instale cosas del sistema sin preguntar.
- Capturas falsas o maquetadas que no sean del bot real.
- Duplicar la misma información en README y docs hasta que se contradigan.

## Restricciones

- Windows es la plataforma objetivo (rutas de fuentes, scripts de PowerShell).
- Node.js >= 20.12.0; Baileys 7.0.2; FFmpeg/ffprobe y yt-dlp en el `PATH`.
- Todo el texto visible y los docs en español; identificadores en inglés.
- UTF-8 sin mojibake: `test/encoding.test.mjs` revisa `.md` y `.js`.
- El QR sale en la terminal y además se guarda en `qr.png` en la raíz.
- El nombre del producto en los docs será **PixelBot**; `bot-stickers` queda como
  nombre del repositorio.

## Enfoques considerados

| Enfoque | Qué hace | Trade-off |
|---------|----------|-----------|
| A. Todo en un README | Un solo archivo con todo | Simple, pero con 38 comandos + instalación + troubleshooting se vuelve un muro |
| B. README portada + `docs/` | README corto y visual; guías en archivos aparte | Más archivos que mantener, pero es el onboarding que se busca |
| C. Mínimo | README actual + problemas comunes | Rápido, no resuelve la instalación ni el uso completo |

**Elegido: B** por decisión de Luis3h. Mantiene el README legible y permite que
cada guía crezca sin romper la portada.

## Qué se construye

### 1. `README.md` (reescritura como portada)

- Título `# PixelBot` + una línea de qué es.
- Insignias estáticas (shields.io): Node >= 20.12, Baileys 7.0.2, Windows,
  licencia propietaria, versión actual.
- Índice (qué es, capturas, funciones, instalación, comandos, problemas,
  configuración, estructura, créditos, licencia).
- "¿Qué es PixelBot?": 3-4 líneas.
- Capturas reales en tabla (imágenes con ancho fijo).
- Tabla de funciones por categoría, enlazando a `docs/COMMANDS.md`.
- Instalación rápida en 6 pasos, enlazando a `docs/INSTALL.md`.
- Conexión de WhatsApp: QR en terminal y `qr.png`.
- Tabla corta de problemas comunes → `docs/TROUBLESHOOTING.md`.
- Configuración → `docs/CONFIGURATION.md`.
- Árbol corto del proyecto.
- Créditos, contribuir y licencia.

### 2. `docs/INSTALL.md`

- Tabla de requisitos con versión y para qué sirve cada uno (obligatorio u
  opcional).
- Instalación automática: `scripts/install-windows.bat`.
- Instalación manual paso a paso: Node, Git, FFmpeg/ffprobe, yt-dlp, Python +
  edge-tts (opcional). Con `winget`, con instalador oficial y verificando con
  `node -v`, `ffmpeg -version`, `yt-dlp --version`.
- Descargar el repo (git clone o ZIP).
- `npm install` (explicar el `postinstall` que parchea Baileys).
- `.env`: copiar `.env.example` → `.env` y qué clave es obligatoria, cuál
  opcional y cuál solo si usas panel.
- `npm start`, qué se espera ver, cómo escanear el QR (WhatsApp >
  Dispositivos vinculados > Vincular dispositivo).
- Primeros comandos para probar (`.help`, `.s`).
- Actualizar el bot (`git pull`, `npm install`).
- Opcionales: panel web, watchdog y tarea programada.

### 3. `docs/COMMANDS.md`

- Prefijo `.`, alias y permisos (creador, admin de grupo).
- Las tablas actuales del README, por categoría, enriquecidas con sintaxis y
  ejemplo por comando.
- Showcase de `.qr` y `.write` (se conservan las imágenes).
- Nota de que `.help` muestra la lista dentro de WhatsApp.

### 4. `docs/TROUBLESHOOTING.md`

Cada entrada con **síntoma / causa probable / solución / cómo verificar**:

- No aparece el QR o no conecta.
- WhatsApp se desconecta o pide vincular otra vez (sin borrar `auth/`: hacer
  respaldo primero).
- `ffmpeg`/`ffprobe` no encontrado.
- yt-dlp falla o TikTok no descarga.
- Error al generar stickers.
- La IA no responde (clave, cuota, respaldo Groq).
- `.tts` no funciona (edge-tts / Python).
- `better-sqlite3` no compila (node-gyp / Build Tools / versión de Node).
- El panel `127.0.0.1:8787` no abre o pide token.
- PowerShell bloquea `watchdog.ps1` / `install-task.ps1` (ExecutionPolicy).
- Dónde ver logs (`logs/`, `config.logLevel`).

### 5. `docs/CONFIGURATION.md`

- Regla: secretos y accesos en `.env`; ajustes en `config.js`.
- Tabla de variables de `.env` (obligatoria/opcional/para qué).
- Recorrido de las secciones de `config.js` con sus valores por defecto.
- Advertencia de no versionar `.env`, `auth/`, `data/`.

### 6. `scripts/install-windows.bat`

- Se ejecuta con doble clic; se mueve a la raíz del proyecto.
- Modo `--check`: solo comprueba el entorno y sale con código de error si falta
  algo obligatorio. Sirve para probarlo sin instalar nada.
- Comprueba: Node (>= 20.12), npm, Git (opcional), FFmpeg, ffprobe, yt-dlp,
  Python (opcional).
- **Obligatorio solo Node >= 20.12 (y npm):** sin eso el bot no arranca; el
  instalador explica y termina con error.
- **FFmpeg, ffprobe y yt-dlp:** no impiden arrancar el bot (solo fallan los
  comandos de media), así que avisa qué dejará de funcionar y pregunta si
  continuar. No aborta en silencio ni sigue como si nada.
- Si el usuario acepta, ofrece instalar lo que falte con `winget` (nunca en
  silencio, siempre preguntando).
- Ejecuta `npm install` mostrando la salida completa y detectando el código de
  salida.
- Crea `.env` desde `.env.example` si no existe y avisa.
- Al final pregunta si quiere arrancar `npm start`.
- `pause` al final para que la ventana no se cierre.

### 7. `assets/capturas/`

Capturas reales aportadas por Luis3h (ya están en `assets/capturas/`). Se
renombran así:

| Archivo actual | Nombre final | Contenido |
|----------------|--------------|-----------|
| `Captura de pantalla 2026-12-16 154026.png` | `help-menu.png` | Menú de `.help` |
| `Captura de pantalla 2026-12-16 154106.png` | `ia-respuesta.png` | La IA respondiendo y mencionando a alguien |
| `Captura de pantalla 2026-12-16 154123.png` | `ia-bienvenida.png` | La IA generando la bienvenida |
| `Captura de pantalla 2026-12-16 154139.png` | `bienvenida-grupo.png` | Tarjeta de bienvenida del grupo |
| (ruta temporal del celular) | `ss-tiktok.png` | `.ss` convirtiendo un TikTok en sticker |

Regla: solo se enlazan en el README las capturas que existan en disco al momento
de escribir los docs; las que falten quedan en una lista para agregarlas
después (una imagen rota es peor que ninguna).

## Decisiones de Luis3h

- Enfoque B (README portada + docs aparte).
- Capturas reales, no maquetas.
- Producto = PixelBot; repositorio = bot-stickers.

## Decisiones del builder (para revisar)

1. **Capturas:** solo se enlazan las que existan en disco; el resto queda en una
   lista de pendientes. La del celular se llama `ss-tiktok.png`.
2. **Prueba del instalador:** el `.bat` tiene un modo `--check` y se verifica
   corriéndolo con el entorno real (todo presente) y con un `PATH` restringido
   (simulando que falta FFmpeg/yt-dlp). No se hace un segundo `npm install` en una
   copia descartable: pesa cientos de MB y no aporta sobre un entorno que ya
   funciona.
3. **Requisitos del instalador:** Node >= 20.12 es fatal; FFmpeg, ffprobe y
   yt-dlp avisan y piden confirmación para continuar; Git y Python son
   silenciosamente opcionales.

## Verificación

- `npm test` completo (incluye encoding).
- Modo `--check` del `.bat` en dos escenarios de `PATH`.
- Revisión manual de los documentos: todos los comandos de `commands/` listados
  y todos los enlaces internos existentes.
- Revisar que `git status` no muestre archivos de `auth/`, `data/`, `.env` ni
  secretos.

## Lo que queda al builder

- Redacción exacta de cada guía y orden de secciones.
- Qué comandos de `winget` citar (verificando cada uno contra la fuente oficial
  antes de escribirlo).
- Cómo estructurar las tablas y ejemplos de comandos.
- Manejo de acentos y detalles del `.bat`.
- Los enlaces entre documentos.

## Criterios de aceptación

- Alguien sin contexto puede seguir `docs/INSTALL.md` de principio a fin y llegar
  a escanear el QR sin adivinar nada.
- El README responde en el primer scroll: qué es, qué hace, qué necesita, cómo se
  instala, cómo se conecta, qué comandos hay y qué hacer si falla.
- Todos los comandos de `commands/` aparecen en `docs/COMMANDS.md`.
- `install-windows.bat` con el entorno completo termina en `npm install` y puede
  arrancar el bot; con algo faltando, explica qué falta y no continúa fingiendo
  éxito.
- `npm test` pasa (incluye el test de encoding).
- No se modifica código del bot, ni `auth/`, ni `.env`, ni `data/`.

## Riesgos

- Las capturas inline dependen de que Luis3h las guarde en la carpeta.
- Los IDs de `winget` pueden cambiar: se documenta también la descarga oficial.
- El `.bat` solo se prueba de verdad en Windows; se simulan entornos con PATH
  incompleto sin tocar las herramientas reales.
