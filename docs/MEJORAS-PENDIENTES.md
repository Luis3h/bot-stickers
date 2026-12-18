# Mejoras pendientes

Sugerencias registradas el 2026-12-18 para futuras sesiones. Los bloques 1, 2 y 6 ya están implementados; del bloque 3 está el código y los tests, pendiente la prueba manual en Android. El resto sigue pendiente.

Se pueden tomar en cualquier orden; cada bloque es independiente salvo donde se indique.

## 1. Supervisión del proceso

- [x] En `index.js`, que `uncaughtException` registre el error y salga con código distinto de 0
      (hoy solo loguea y el proceso sigue vivo en estado indefinido).
- [x] Crear un watchdog portable que reemplace `scripts/watchdog.ps1` en Linux/Termux,
      con variantes para bash, pm2 y systemd.
- [x] Criterio de aceptación: matar el proceso a la fuerza y verificar que el watchdog lo
      levanta de nuevo en las tres plataformas.

## 2. Verificación de dependencias al arranque

- [x] En `index.js`, antes de `start()`, comprobar que `ffmpeg`, `ffprobe`, `yt-dlp` y `python`
      existen en PATH.
- [x] Avisar en consola qué comandos quedan deshabilitados si falta cada uno
      (por ejemplo, sin `yt-dlp` no hay `.yt`, `.tiktok` ni descargas).
- [x] Criterio de aceptación: arrancar con una dependencia fuera de PATH muestra el aviso
      y el bot sigue funcionando para el resto de comandos.

## 3. Portabilidad (Linux/Termux)

- [x] En `config.js`, detectar plataforma (`process.env.PREFIX` para Termux,
      `os.platform()` para el resto) y elegir `fontFile` con fallback a una fuente
      incluida en `assets/`.
- [x] Desactivar `openBrowser` fuera de Windows.
- [x] Crear `scripts/install-termux.sh` (dependencias del sistema, npm install, patch de Baileys).
- [ ] Criterio de aceptación: `npm start` arranca en Termux sin rutas de Windows ni errores
      por fuente o navegador ausente. (pendiente: prueba manual en un Android físico)

## 4. Anti-baneo de envíos

- [ ] En `utils/outgoing.js`, agregar una cola FIFO con delay de 800-1500 ms más jitter
      entre mensajes al mismo chat.
- [ ] Agregar un circuit breaker que pause los envíos si fallan en cadena.
- [ ] Criterio de aceptación: varios envíos seguidos al mismo chat salen espaciados y,
      ante una racha de fallos, la cola se detiene en lugar de insistir.

## 5. Resiliencia de mensajes

- [ ] Cola de pendientes o reintento de envíos cuando el socket esté caído.
- [ ] Cachear `fetchLatestBaileysVersion()` (hoy se pide en cada conexión/reintento).
- [ ] Cancelar trabajos de `ffmpeg` huérfanos si cae la conexión.
- [ ] Criterio de aceptación: con una desconexión breve, los mensajes encolados salen al
      reconectar y no quedan procesos `ffmpeg` colgados.

## 6. Higiene del proyecto

- [x] Corregir `license` en `package.json`: hay `LICENSE` pero dice `UNLICENSED`.
- [x] Ampliar `.github/workflows/ci.yml`:
  - [x] matriz de Node `[20, 22]`
  - [x] `permissions: contents: read`
- [x] Agregar tests de integración:
  - [x] desconexión a mitad de un mensaje
  - [x] `ffmpeg` colgado
  - [x] SQLite corrupto
- [x] Crear `SECURITY.md` y `PRIVACY.md` documentando `auth/` y `data/pixelbot.sqlite`
      (sesión de WhatsApp y datos del bot; nunca compartirlos).
