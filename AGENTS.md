# AGENTS.md

WhatsApp sticker bot: Node.js ESM (>= 20.12), Baileys, better-sqlite3. Entry point is `index.js`; runtime settings live in `config.js`, not env vars.

## Commands

- `npm test` - full suite (`node --test test/*.test.mjs`).
- `node --test test/<file>.test.mjs` - one test file.
- `node --test --test-name-pattern="<name>" test/<file>.test.mjs` - one test.
- `npm start` - runs the live bot and connects to WhatsApp. Do not use it to verify changes; run tests or import the module directly.
- `npm install` triggers `postinstall` -> `scripts/patch-baileys.mjs`, which patches `node_modules/@whiskeysockets/baileys` (LID fix). After reinstalling/updating Baileys run `node scripts/patch-baileys.mjs`; never hand-edit `node_modules` as the fix.

There is no lint, formatter, or typecheck step.

## Versioning

Antes de cada push con cambios en el bot, sube la versión en package.json y package-lock.json según versionado semántico: patch para arreglos y mejoras internas, minor para funciones o comportamientos nuevos, major para cambios que rompan el uso o la configuración. Una sola subida por tanda de cambios. Cambios solo de documentación o pruebas no suben versión. Dime qué versión propones antes de hacer push.

## Architecture

- `index.js` wires the Baileys socket, SQLite, scheduler, web panel and message dispatch.
- `commands/*.js` are auto-registered: every file exporting a default `{ name, run }` is loaded by `utils/commands.js` at startup. No manual registry - add a file (and optional `aliases`). Commands receive `ctx` with `reply`, `send`, `invoke`, `args`, `argsText`.
- `utils/` holds shared logic (media/sticker pipelines, DB, AI, moderation, stats). `web/` is the local panel. `scripts/` has helpers, some imported by runtime code (e.g. `scripts/backup.mjs`).
- `config.paths` defines auth/temp/stickers/db/backups/logs; `data/tmp` is scratch space for media jobs.
- `PLAN.md` is the historical changelog and `README.md` the command overview; don't treat them as current API docs.

## Conventions and gotchas

- User-facing text, comments and docs are Spanish; identifiers are English. Keep that split.
- `test/encoding.test.mjs` rejects mojibake/replacement characters in `.js/.mjs/.md` under `utils`, `commands`, `scripts`, `web`, `test`, plus `index.js`/`config.js`. Write UTF-8 and run tests after editing Spanish text.
- Tests are unit tests: no WhatsApp, network or ffmpeg needed, and they must not touch `data/`. Use `fs.mkdtempSync(os.tmpdir())` and clean up in `after()`. Importing `utils/commands.js` loads every command and may initialize SQLite, so point `config.paths.db` at a temp DB first - see `test/commands.test.mjs`.
- Live state: `auth/` (WhatsApp session), `.env`/`pixelbot.env` (secrets) and `data/pixelbot.sqlite*` (real DB). Never delete or reset them; never print secrets.
- Runtime helpers `ffmpeg`, `ffprobe` and `yt-dlp` must be on PATH (or update their paths in `config.js`). Media logic lives in `utils/soundsticker.js`, `utils/stickers.js` and `utils/loopdetect.js`.
- `.env` is loaded via `process.loadEnvFile` and only holds keys/tokens. Add new non-secret settings to `config.js`.
- Deployment target is Windows (PowerShell scripts, Windows font paths); prefer npm scripts over shell-specific chaining.
