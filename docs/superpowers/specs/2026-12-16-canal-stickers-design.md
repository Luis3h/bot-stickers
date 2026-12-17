# Diseño: etiqueta "Ver canal" y copia de stickers al canal

Fecha: 2026-12-16

## Intención

Que cada sticker que PixelBot genera y entrega salga con la etiqueta/botón
"Ver canal" apuntando a un canal de WhatsApp configurable, y que además se
publique una copia en ese canal. Todo opcional y configurable. Los stickers
que mandan los usuarios nunca se tocan.

## Alcance

Dentro:

- Stickers recién generados: `.s`, `.ss` (incluye enlaces de YouTube),
  `.write`, `.tiktok` (incluye los mismos comandos cuando los invoca la IA).
- Etiqueta en el sticker que recibe el usuario y copia del sticker al canal.

Fuera:

- `.get` (sticker guardado), `.qr` y `.img`.
- Copiar stickers que envían los usuarios.
- Llevar el audio de los stickers con sonido a la copia del canal.
- Leer o moderar mensajes del canal.

## Restricciones

- El bot debe ser administrador del canal para poder publicar.
- `@newsletter` ya está excluido en `utils/access.js`, así que lo que el bot
  publique en el canal no dispara comandos: no hay bucle.
- La etiqueta "Ver canal" depende de `contextInfo.forwardedNewsletterMessageInfo`
  (el campo que usa WhatsApp al reenviar de un canal). Que el cliente lo
  muestre sobre un sticker hay que verificarlo en un teléfono real.
- La configuración no secreta vive en `config.js`; `.env` solo guarda
  claves/tokens.

## Enfoques considerados

- **A. Helper explícito por comando (elegido).** Un módulo `utils/channel.js`
  con `sendBotSticker`/`sendBotSoundSticker`, usados solo por los comandos en
  alcance. El alcance queda escrito en cada comando y `.qr`/`.img`/`.get` no
  se pueden colar. Costo: ~5 archivos tocados.
- **B. Hook central con allowlist.** Enganchar en `ctx.send` y en
  `sendSoundSticker` según el nombre del comando. Menos archivos, pero el
  alcance queda escondido en una lista de nombres (con alias de por medio) y
  el sticker con sonido necesita su gancho igual.
- **C. Hook en `sendTracked` según la forma del contenido.** Descartado: ahí
  no se distingue un sticker generado por el bot de uno reenviado por `.get`,
  ni de qué comando viene.

## Diseño

### Configuración

Sección nueva en `config.js`:

```js
channel: {
  enabled: false,
  jid: '',        // 1203...@newsletter
  name: '',       // nombre visible en la etiqueta
  tagStickers: true,    // etiqueta "Ver canal" en el sticker del chat
  mirrorStickers: true, // copia del sticker en el canal
},
```

Si `enabled` es falso o falta el `jid`, la función queda apagada (se avisa
una vez por consola). `tagStickers` y `mirrorStickers` son independientes.

### Módulo nuevo: `utils/channel.js`

```js
channelReady()                 // config válida?
withChannelTag(content)        // copia del contenido con la etiqueta
mirrorSticker(sock, content)    // publica en el canal; nunca lanza
sendBotSticker(ctx, content, options)
sendBotSoundSticker(ctx, parts, options)
```

- `withChannelTag` no muta el original: devuelve una copia con
  `contextInfo.forwardedNewsletterMessageInfo` = `{ newsletterJid, newsletterName,
  serverMessageId: 0, contentType: 1 }`, conservando cualquier `contextInfo`
  previo.
- `mirrorSticker` manda `{ sticker, isAnimated, width, height }` (lo que exista)
  con `sock.sendMessage(jid, ...)`, sin etiqueta y sin cita. Los errores se
  registran y no se propagan.

### Puntos de integración

- `commands/sticker.js`, `commands/write.js`: `ctx.send(sticker)` pasa a
  `sendBotSticker(ctx, sticker)`.
- `commands/ss.js`: sticker de imagen a `sendBotSticker`; stickers con sonido
  a `sendBotSoundSticker`.
- `commands/tiktok.js`: sticker con sonido a `sendBotSoundSticker`.
- `utils/sound/send.js`: acepta `options.contextInfo` y lo mezcla en el
  `stickerMessage` (o en el contenido del envío simple) antes de enviar.

### Orden y errores

Primero se manda el sticker al usuario; solo si eso sale bien se dispara la
copia al canal, sin esperarla (`.catch` que registra). Un fallo del canal
nunca rompe la respuesta al usuario.

### Límite conocido: stickers con sonido

La copia al canal lleva solo el sticker visual. Baileys no puede enviar
sticker + audio en un mismo mensaje por `sendMessage`, y el relay manual que
usa el bot no codifica mensajes para `@newsletter`.

### Pruebas

- `test/channel.test.mjs` (node:test, sin WhatsApp ni red): la etiqueta se
  agrega y conserva el `contextInfo` previo; con la función apagada no cambia
  nada; `mirrorSticker` envía al JID del canal sin etiqueta y traga errores;
  `sendBotSticker` manda primero al chat y luego al canal con un `ctx`/`sock`
  falsos.
- Correr `npm test`, incluido `test/encoding.test.mjs` (hay texto nuevo en
  español).

### Documentación

Actualizar `docs/CONFIGURATION.md` con la sección `channel`.

## Pendientes

- JID y nombre reales del canal (los pone el usuario en `config.js`).
- Verificación en un teléfono real de que la etiqueta se ve sobre un sticker.
  Si el cliente no la muestra, la alternativa es `contextInfo.externalAdReply`
  con el enlace del canal.
- Subir la versión de `package.json` (minor: función nueva) antes de cualquier
  push.
