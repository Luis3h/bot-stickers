# Supervisión del proceso y watchdog portable

Bloque 1 de `docs/MEJORAS-PENDIENTES.md`. Diseño corto aprobado el 2026-12-18.

## Intención

Que un error no controlado no deje el bot vivo en estado indefinido y que la
supervisión funcione fuera de Windows (Linux/Termux, pm2 y systemd).

## Hallazgos

- `index.js` registra `uncaughtException` y `unhandledRejection` solo con
  `console.log`: el proceso sigue vivo después del error.
- `scripts/watchdog.ps1` reinicia `npm start`, vigila `data/health.json`
  (latido cada 30 s, cuelgue > 120 s), rota logs y aplica backoff 5/10/30/60 s.
  Es solo Windows.
- `utils/health.js` escribe ese latido y `config.watchdog` ya expone
  `heartbeatMs` y `staleAfterMs`.

## Objetivos

- En `index.js`, `uncaughtException` registra el error y sale con código 1
  (limpieza best-effort antes de salir).
- Watchdog portable con variantes para bash/Termux, pm2 y systemd.

## No objetivos

- Cambiar la política de reconexión de Baileys.
- Cambiar `unhandledRejection`: sigue solo logueando, como pide el documento.

## Supuestos y restricciones

- El bot ya exige Node >= 20.12 en todas las plataformas, así que el watchdog
  puede usar Node.
- Los tests son unitarios: sin WhatsApp, red ni ffmpeg, y nunca tocan `data/`
  (AGENTS.md).

## Enfoques considerados

- **A (elegido): núcleo en Node + envoltorios.** Un solo motor probado en
  Windows/Linux/Termux, con `watchdog.sh`, configuración pm2 y unidad systemd
  alrededor.
- **B: bash puro + configs.** Descartado: duplica la lógica del `.ps1`, no se
  puede probar en esta máquina (no hay bash) y el criterio de aceptación
  quedaría sin verificar.

## Diseño elegido

- `scripts/watchdog.mjs`: supervisa un comando (`npm start` por defecto),
  detecta salida y cuelgue vía `health.json`, aplica backoff exponencial,
  escribe logs diarios y se detiene limpio con SIGINT/SIGTERM.
- `scripts/watchdog.sh`: envoltorio mínimo para bash/Termux que ejecuta el
  núcleo Node.
- pm2: `ecosystem.config.cjs` con autorestart y backoff.
- systemd: `scripts/systemd/bot-stickers.service` con `Restart=always`.
- Tests en `test/watchdog.test.mjs`: hijo falso, matarlo a la fuerza y
  verificar que el watchdog lo relanza; decisiones de stale/backoff con rutas
  temporales, sin tocar `data/`.

## Lo que queda al implementador

Nombres exactos de flags/opciones, formato de logs, detalles de la unidad
systemd y del ecosystem de pm2.

## Verificación

- `npm test`.
- Prueba manual: arrancar el watchdog sobre un comando de prueba, matar el
  hijo a la fuerza y ver que vuelve a levantarlo.
