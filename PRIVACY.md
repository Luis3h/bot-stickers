# Privacidad

PixelBot es un bot auto-alojado: corre en la máquina de quien lo instala y no
envía datos al autor del proyecto. Esta página describe qué guarda, dónde y qué
sale de la máquina.

## Qué guarda y dónde

| Dato | Ubicación | Para qué |
| --- | --- | --- |
| Sesión de WhatsApp (credenciales y claves) | `auth/` | Mantener el bot vinculado sin escanear el QR cada vez |
| Historial de chat, ajustes de grupos, encuestas y votos, estadísticas por miembro y comando, pares clave-valor (pausa, AFK, etc.) | `data/pixelbot.sqlite` (con sus archivos WAL) | Memoria de la IA, funciones del bot y estadísticas |
| Stickers guardados con `.save` | `data/stickers/` | Reenviarlos después |
| Registros de ejecución | `logs/` | Diagnóstico de errores |
| Copias de seguridad | `%LOCALAPPDATA%\pixelbot\backups` (o `~/.local/share/pixelbot/backups`) | Respaldo de `auth/`, `.env` y la base de datos; se conservan las últimas 7 |
| Claves de API | `.env` / `pixelbot.env` | Acceso a los servicios externos configurados |
| `data/ai-memory.json`, `data/groups.json` | `data/` | Formato viejo: solo se leen una vez para migrar a SQLite |

Nada de esto se sube al repositorio: `auth/`, `.env`, la base de datos y las
copias están excluidas en `.gitignore`.

## Qué sale de la máquina

Solo lo necesario para el comando que se está usando:

- **IA** (menciones a `@pixelbot` o `.ia`): el texto del mensaje, el contexto
  reciente del chat y, si el comando lo pide, media, hacia el proveedor
  configurado (Google Gemini o Groq).
- **Descargas** (`.yt`, `.tiktok`, `.ss` con enlaces): la URL hacia YouTube,
  TikTok u otros servicios.
- **Otros comandos**: clima, búsqueda, traducción o TTS consultan su servicio
  cuando se usan.

No hay envío de datos a terceros por fuera de esos comandos.

## Cuánto se conserva

El historial de la IA y las estadísticas se conservan hasta que el operador las
borre; el historial se poda solo según los límites de `config.js`. Las copias de
seguridad rotan y se conservan las últimas 7.

## Cómo borrar tus datos

1. Detén el bot.
2. Cierra la sesión desde WhatsApp (Dispositivos vinculados) y borra `auth/`.
3. Borra `data/pixelbot.sqlite*`, `data/stickers/`, `logs/` y las copias en
   `%LOCALAPPDATA%\pixelbot\backups`.
4. Para borrar solo la memoria de la IA y el perfil de estilo: `npm run reset:memory`.

## Responsabilidad del operador

Quien corre el bot decide dónde y con quién, y debe avisar a los participantes
del grupo que hay un bot. El autor del proyecto no recibe ni controla esos datos.

¿Encontraste un problema de seguridad? Mira [SECURITY.md](SECURITY.md).
