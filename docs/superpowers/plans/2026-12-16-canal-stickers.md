# Etiqueta "Ver canal" y copia de stickers al canal - Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los stickers recién generados por PixelBot salgan con la etiqueta "Ver canal" de un canal configurable y se publiquen también en ese canal.

**Architecture:** Un módulo nuevo `utils/channel.js` concentra la etiqueta (`contextInfo.forwardedNewsletterMessageInfo`) y la copia al canal. Los comandos en alcance (`.s`, `.ss`, `.write`, `.tiktok`) lo usan en lugar de `ctx.send`/`sendSoundSticker`; `.qr`, `.img` y `.get` no se tocan.

**Tech Stack:** Node.js >= 20.12, ESM, Baileys 7.0.2, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-canal-stickers-design.md`

## Restricciones globales

- Node.js >= 20.12, ESM (`import`/`export`).
- Texto visible, comentarios y docs en español; identificadores y nombres de funciones en inglés.
- Configuración no secreta en `config.js`; `.env` solo claves/tokens.
- Pruebas unitarias con `node:test`: sin WhatsApp, red ni ffmpeg, y sin tocar `data/`.
- La respuesta al usuario nunca depende de que el canal funcione.
- No se ejecuta `npm start` para verificar: el bot en vivo no se usa en pruebas.

## Review Focus

- **Cita + etiqueta:** cuando el sticker cita un mensaje, la etiqueta no debe pisar `stanzaId`, `participant` ni `quotedMessage`.
- **Sticker con sonido:** el `contextInfo` debe viajar en el `stickerMessage` que se relaya, no perderse en la rama con audio.
- **Canal mal configurado:** JID vacío o que no termina en `@newsletter` no debe intentar enviar ni romper nada.
- **Fallo del canal:** si el envío al canal falla, el sticker del usuario ya salió y el comando no lanza.
- **Comandos excluidos:** `.qr`, `.img` y `.get` no deben llevar etiqueta ni copia al canal.

---

### Task 1: Configuración y núcleo del canal

**Files:**
- Modify: `config.js`
- Create: `utils/channel.js`
- Test: `test/channel.test.mjs`

**Interfaces:**
- Produces:
  - `channelSettings() -> { enabled: boolean, jid: string, name: string, tagStickers: boolean, mirrorStickers: boolean }`
  - `channelContextInfo() -> object | null`
  - `withChannelTag(content: object) -> object`
  - `mirrorSticker(sock: object, content: object) -> Promise<object | null>`

- [ ] **Step 1: Escribir las pruebas que fallan**

Crea `test/channel.test.mjs`:

```js
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import config from '../config.js'
import {
  channelContextInfo,
  channelSettings,
  mirrorSticker,
  withChannelTag,
} from '../utils/channel.js'

const original = config.channel
const CHANNEL = '120363000000000001@newsletter'

function setChannel(values = {}) {
  config.channel = {
    enabled: true,
    jid: CHANNEL,
    name: 'PixelBot',
    tagStickers: true,
    mirrorStickers: true,
    ...values,
  }
}

after(() => {
  config.channel = original
})

test('channelSettings apaga el canal sin JID valido', () => {
  setChannel({ jid: '' })
  assert.equal(channelSettings().enabled, false)

  setChannel({ jid: 'grupo@g.us' })
  assert.equal(channelSettings().enabled, false)

  setChannel()
  assert.deepEqual(channelSettings(), {
    enabled: true,
    jid: CHANNEL,
    name: 'PixelBot',
    tagStickers: true,
    mirrorStickers: true,
  })
})

test('withChannelTag agrega la etiqueta y conserva el contextInfo previo', () => {
  setChannel()
  const tagged = withChannelTag({
    sticker: Buffer.from('webp'),
    contextInfo: { stanzaId: 'cita-1' },
  })

  assert.equal(tagged.contextInfo.stanzaId, 'cita-1')
  assert.deepEqual(tagged.contextInfo.forwardedNewsletterMessageInfo, {
    newsletterJid: CHANNEL,
    newsletterName: 'PixelBot',
    serverMessageId: 0,
    contentType: 1,
  })
})

test('withChannelTag no cambia nada si la etiqueta esta apagada', () => {
  const content = { sticker: Buffer.from('webp') }

  setChannel({ tagStickers: false })
  assert.equal(withChannelTag(content), content)

  setChannel({ enabled: false })
  assert.equal(withChannelTag(content), content)
  assert.equal(channelContextInfo(), null)
})

test('mirrorSticker publica el sticker en el canal sin etiqueta', async () => {
  setChannel()
  const sent = []
  const sock = {
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: 'canal-1' } }
    },
  }

  await mirrorSticker(sock, {
    sticker: Buffer.from('webp'),
    isAnimated: true,
    width: 512,
    height: 512,
    contextInfo: { forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL } },
  })

  assert.equal(sent.length, 1)
  assert.equal(sent[0].jid, CHANNEL)
  assert.equal(sent[0].content.contextInfo, undefined)
  assert.equal(sent[0].content.isAnimated, true)
  assert.equal(sent[0].content.width, 512)
})

test('mirrorSticker no rompe si el canal falla', async () => {
  setChannel()
  const sock = {
    sendMessage: async () => {
      throw new Error('sin conexion')
    },
  }

  assert.equal(await mirrorSticker(sock, { sticker: Buffer.from('webp') }), null)
})
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `node --test test/channel.test.mjs`
Expected: FAIL al importar `../utils/channel.js` ("Cannot find module").

- [ ] **Step 3: Agregar la sección `channel` a `config.js`**

Después del bloque `soundSticker`:

```js
  // Etiqueta "Ver canal" y copia de los stickers generados al canal de WhatsApp.
  // jid: 1203...@newsletter (el bot debe ser admin del canal).
  channel: {
    enabled: false,
    jid: '', // 1203...@newsletter
    name: '', // nombre visible en la etiqueta
    tagStickers: true, // etiqueta "Ver canal" en el sticker que recibe el usuario
    mirrorStickers: true, // publica una copia del sticker en el canal
  },
```

- [ ] **Step 4: Implementar `utils/channel.js`**

```js
import config from '../config.js'

export function channelSettings() { ... }
export function channelContextInfo() { ... }
export function withChannelTag(content) { ... }
export async function mirrorSticker(sock, content) { ... }
```

Comportamiento exacto:
- `channelSettings()`: lee `config.channel`; `jid` recortado; `enabled` solo si `channel.enabled === true` y el JID termina en `@newsletter`; `tagStickers`/`mirrorStickers` son `true` salvo que valgan `false`; `name` recortado.
- `channelContextInfo()`: `null` si no está habilitado o `tagStickers` es falso; si no, `{ forwardedNewsletterMessageInfo: { newsletterJid, newsletterName: name || 'Canal', serverMessageId: 0, contentType: 1 } }`.
- `withChannelTag(content)`: si no hay contexto devuelve `content` tal cual; si lo hay, devuelve una copia con `contextInfo: { ...(content.contextInfo || {}), ...contexto }`.
- `mirrorSticker(sock, content)`: `null` si no está habilitado, si `mirrorStickers` es falso o si no hay `content.sticker`; arma `{ sticker }` copiando `isAnimated`, `width` y `height` si existen; `await sock.sendMessage(jid, copia)`; si falla, registra `[WARN] No pude publicar el sticker en el canal: <mensaje>` y devuelve `null`.

- [ ] **Step 5: Correr las pruebas y ver que pasan**

Run: `node --test test/channel.test.mjs`
Expected: PASS (5 pruebas).

- [ ] **Step 6: Commit**

`git add config.js utils/channel.js test/channel.test.mjs`
`git commit -m "agrega el nucleo del canal para stickers"`

---

### Task 2: Envío de stickers simples (`.s`, `.ss` imagen, `.write`)

**Files:**
- Modify: `utils/channel.js`
- Modify: `commands/sticker.js` (línea del `ctx.send(sticker)`)
- Modify: `commands/write.js` (línea del `ctx.send(sticker)`)
- Modify: `commands/ss.js` (envío del sticker de imagen)
- Test: `test/channel.test.mjs`

**Interfaces:**
- Consumes: `withChannelTag`, `mirrorSticker` de Task 1.
- Produces: `sendBotSticker(ctx: object, content: object, options?: object) -> Promise<object>`

- [ ] **Step 1: Escribir las pruebas que fallan**

Agrega a `test/channel.test.mjs` (junto con `sendBotSticker` en el import):

```js
test('sendBotSticker manda al chat con etiqueta y copia al canal', async () => {
  setChannel()
  const calls = []
  const ctx = {
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: 'canal-1' } }
      },
    },
    send: async (content, options) => {
      calls.push({ jid: 'chat', content, options })
      return { key: { id: 'chat-1' } }
    },
  }
  const quoted = { key: { id: 'cita-1' } }

  await sendBotSticker(ctx, { sticker: Buffer.from('webp') }, { quoted })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls[0].jid, 'chat')
  assert.deepEqual(calls[0].options, { quoted })
  assert.ok(calls[0].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[1].jid, CHANNEL)
  assert.equal(calls[1].content.contextInfo, undefined)
})

test('sendBotSticker no copia al canal si el envio al chat falla', async () => {
  setChannel()
  let channelCalls = 0
  const ctx = {
    sock: {
      sendMessage: async () => {
        channelCalls += 1
      },
    },
    send: async () => {
      throw new Error('fallo el chat')
    },
  }

  await assert.rejects(sendBotSticker(ctx, { sticker: Buffer.from('webp') }))
  assert.equal(channelCalls, 0)
})
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `node --test test/channel.test.mjs`
Expected: FAIL porque `sendBotSticker` no existe.

- [ ] **Step 3: Implementar `sendBotSticker` en `utils/channel.js`**

Firma: `export async function sendBotSticker(ctx, content, options)`

Comportamiento exacto: `const result = await ctx.send(withChannelTag(content), options)`; luego
`void mirrorSticker(ctx.sock, content)`; devuelve `result`. Si `ctx.send` lanza, el espejo no se dispara.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `node --test test/channel.test.mjs`
Expected: PASS.

- [ ] **Step 5: Cambiar los envíos de los comandos en alcance**

- `commands/sticker.js`: importa `sendBotSticker` de `../utils/channel.js` y reemplaza `await ctx.send(sticker)` por `await sendBotSticker(ctx, sticker)`.
- `commands/write.js`: lo mismo en el envío final del sticker.
- `commands/ss.js`: en `stickerFromImage`, reemplaza `ctx.send(sticker, { quoted: ctx.message })` por `sendBotSticker(ctx, sticker, { quoted: ctx.message })`.

No tocar `.qr` (`commands/qr.js`), `.img` (`commands/img.js`) ni `.get` (`commands/get.js`).

- [ ] **Step 6: Verificar que no quedaron envíos sin cambiar y correr la suite**

Run: `Select-String -Path commands/sticker.js,commands/write.js,commands/ss.js,commands/qr.js,commands/img.js,commands/get.js -Pattern 'ctx.send\(sticker'`
Expected: no aparece en las tres primeras; sí en `qr.js`, `img.js` y `get.js`.

Run: `npm test`
Expected: toda la suite PASS.

- [ ] **Step 7: Commit**

`git add utils/channel.js commands/sticker.js commands/write.js commands/ss.js test/channel.test.mjs`
`git commit -m "etiqueta y copia al canal los stickers simples"`

---

### Task 3: Stickers con sonido (`.ss`, `.tiktok`)

**Files:**
- Modify: `utils/sound/send.js`
- Modify: `utils/channel.js`
- Modify: `commands/ss.js`
- Modify: `commands/tiktok.js`
- Test: `test/channel.test.mjs`

**Interfaces:**
- Consumes: `sendSoundSticker(sock, jid, parts, options)` ahora acepta `options.contextInfo`.
- Produces: `sendBotSoundSticker(ctx: object, parts: object, options?: object) -> Promise<object>`

- [ ] **Step 1: Escribir las pruebas que fallan**

Agrega a `test/channel.test.mjs` (importa `sendSoundSticker` de `../utils/soundsticker.js` y `sendBotSoundSticker` de `../utils/channel.js`):

```js
test('sendSoundSticker agrega contextInfo al sticker sin audio', async () => {
  const sent = []
  const sock = {
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options })
      return { key: { id: 'enviado-1' } }
    },
  }
  const contextInfo = { forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL } }

  await sendSoundSticker(sock, 'grupo@g.us', { sticker: Buffer.from('webp') }, { contextInfo })

  assert.deepEqual(sent[0].content.contextInfo, contextInfo)
})

test('sendSoundSticker conserva cita y contextInfo en el sticker con audio', async () => {
  const relayed = []
  const sock = {
    user: { id: '111111111111:6@s.whatsapp.net' },
    waUploadToServer: async () => ({
      mediaUrl: 'https://mmg.whatsapp.net/fake',
      directPath: '/fake',
    }),
    relayMessage: async (jid, message) => {
      relayed.push({ jid, message })
    },
  }
  const quoted = {
    key: { remoteJid: 'grupo@g.us', id: 'mensaje-1', participant: '222222222222@s.whatsapp.net' },
    message: { conversation: '.ss' },
  }
  const contextInfo = {
    forwardedNewsletterMessageInfo: { newsletterJid: CHANNEL, newsletterName: 'PixelBot' },
  }

  await sendSoundSticker(
    sock,
    'grupo@g.us',
    { sticker: Buffer.from('webp'), audio: Buffer.from('ogg'), seconds: 3 },
    { quoted, contextInfo },
  )

  assert.equal(relayed.length, 1)
  assert.equal(relayed[0].message.stickerMessage.contextInfo.stanzaId, 'mensaje-1')
  assert.equal(
    relayed[0].message.stickerMessage.contextInfo.forwardedNewsletterMessageInfo.newsletterJid,
    CHANNEL,
  )
})

test('sendBotSoundSticker manda al chat con etiqueta y copia al canal', async () => {
  setChannel()
  const calls = []
  const ctx = {
    jid: 'chat@g.us',
    sock: {
      sendMessage: async (jid, content) => {
        calls.push({ jid, content })
        return { key: { id: `enviado-${calls.length}` } }
      },
    },
  }

  await sendBotSoundSticker(ctx, { sticker: Buffer.from('webp') })
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls[0].jid, 'chat@g.us')
  assert.ok(calls[0].content.contextInfo.forwardedNewsletterMessageInfo)
  assert.equal(calls[1].jid, CHANNEL)
  assert.equal(calls[1].content.contextInfo, undefined)
})
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `node --test test/channel.test.mjs`
Expected: FAIL: el `contextInfo` no llega y `sendBotSoundSticker` no existe.

- [ ] **Step 3: Aceptar `contextInfo` en `utils/sound/send.js`**

- Extrae `const { quoted, contextInfo } = options`.
- Rama sin audio: agrega `contextInfo` al contenido del sticker antes de `sendTracked`.
- Rama con audio: después de `message.message.stickerMessage.audioMessage = ...`, mezcla
  `message.message.stickerMessage.contextInfo = { ...(message.message.stickerMessage.contextInfo || {}), ...contextInfo }`
  (solo si `contextInfo` viene).

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `node --test test/channel.test.mjs`
Expected: PASS salvo la de `sendBotSoundSticker` (todavía no existe).

- [ ] **Step 5: Implementar `sendBotSoundSticker` en `utils/channel.js`**

Firma: `export async function sendBotSoundSticker(ctx, parts, options = {})`

Comportamiento exacto: obtiene `channelContextInfo()`; llama
`sendSoundSticker(ctx.sock, ctx.jid, parts, contexto ? { ...options, contextInfo: contexto } : options)`;
dispara `void mirrorSticker(ctx.sock, parts)`; devuelve el resultado. El espejo no se espera y
sus errores los absorbe `mirrorSticker`.

- [ ] **Step 6: Correr las pruebas y ver que pasan**

Run: `node --test test/channel.test.mjs`
Expected: PASS.

- [ ] **Step 7: Cambiar los envíos con sonido**

- `commands/ss.js`: reemplaza el import de `sendSoundSticker` por `sendBotSoundSticker` desde `../utils/channel.js`; en los dos envíos con sonido usa `sendBotSoundSticker(ctx, parts, { quoted: ctx.message })`.
- `commands/tiktok.js`: reemplaza el import de `sendSoundSticker` por `sendBotSoundSticker` desde `../utils/channel.js`; usa `await sendBotSoundSticker(ctx, sticker, quoted)`.

- [ ] **Step 8: Correr la suite completa**

Run: `npm test`
Expected: toda la suite PASS.

- [ ] **Step 9: Commit**

`git add utils/channel.js utils/sound/send.js commands/ss.js commands/tiktok.js test/channel.test.mjs`
`git commit -m "etiqueta y copia al canal los stickers con sonido"`

---

### Task 4: Documentación, versión y cierre

**Files:**
- Modify: `docs/CONFIGURATION.md`
- Modify: `package.json`, `package-lock.json`

- [ ] **Step 1: Documentar la sección `channel`**

En la tabla de secciones de `config.js` de `docs/CONFIGURATION.md`, agrega:

`| channel | Etiqueta "Ver canal" y copia de los stickers generados al canal | apagado |`

Y debajo un ejemplo corto:

```js
channel: {
  enabled: true,
  jid: '1203...@newsletter',
  name: 'Mi canal',
  tagStickers: true,
  mirrorStickers: true,
}
```

- [ ] **Step 2: Subir la versión (minor: función nueva)**

Run: `npm version 3.11.0 --no-git-tag-version`
Expected: `package.json` y `package-lock.json` quedan en `3.11.0`. Es la versión que se propone antes de cualquier push.

- [ ] **Step 3: Correr la suite completa una última vez**

Run: `npm test`
Expected: toda la suite PASS, incluido `test/encoding.test.mjs`.

- [ ] **Step 4: Commit**

`git add docs/CONFIGURATION.md package.json package-lock.json`
`git commit -m "documenta el canal de stickers y sube a 3.11.0"`

- [ ] **Step 5: Prueba manual en teléfono real (la hace el usuario, no el agente)**

No ejecutar `npm start` en esta tarea. Cuando el usuario conecte el bot con un canal real:
1. `.s` con una imagen: el sticker debe mostrar "Ver canal" y aparecer en el canal.
2. `.ss` con un video: el sticker con sonido debe aparecer en el canal (sin audio en la copia).
3. `.write`: misma etiqueta y copia.
4. `.qr`, `.img`, `.get`: sin etiqueta y sin copia.
5. Si el cliente no muestra "Ver canal" sobre el sticker, probar `contentType: 2` y luego `externalAdReply` con el enlace del canal antes de dar la función por terminada.
