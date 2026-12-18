# Seguridad

PixelBot se conecta a una cuenta real de WhatsApp y guarda su sesión en disco.
Trata esta carpeta como si fuera la contraseña de la cuenta.

## Versiones soportadas

Solo la última versión del repositorio recibe arreglos de seguridad.

## Cómo reportar un problema

No abras un issue público con los detalles. Usa el reporte privado de
vulnerabilidades de GitHub (pestaña **Security** → **Report a vulnerability**)
en [Luis3h/bot-stickers](https://github.com/Luis3h/bot-stickers), o contacta a
Luis3h por privado.

Incluye:

- versión de PixelBot y de Node.js,
- pasos para reproducirlo,
- impacto que crees que tiene,
- si aplica, una prueba de concepto mínima.

## Qué no adjuntar nunca

- `auth/` o cualquier copia de la sesión de WhatsApp,
- `.env`, `pixelbot.env` u otros archivos con claves o tokens,
- `data/pixelbot.sqlite` ni sus copias de seguridad,
- números de teléfono, JIDs o tokens sin redactar.

Si el problema necesita esos datos para reproducirse, describe su estructura y
redacta lo sensible antes de enviarlo.

## Buenas prácticas de despliegue

- Restringe quién puede hablarle al bot (`allowedJids` / `onlyGroupJid` en `config.js`).
- No expongas el panel web a internet: está pensado para uso local y está protegido por un token.
- Revisa qué herramientas de PC tiene habilitadas la IA antes de usarla en un grupo público.
- Mantén Node.js y las dependencias actualizadas, y no compartas la carpeta del proyecto con `auth/` incluida.

La documentación de datos guardados está en [PRIVACY.md](PRIVACY.md).
