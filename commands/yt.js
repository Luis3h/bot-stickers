import sharp from 'sharp'
import { isSmallTalkRequest } from '../utils/intent.js'
import {
  cacheKeyFor,
  downloadYtMusicAudio,
  extractYoutubeVideoId,
  fetchYtMusicSong,
  formatDuration,
  MAX_AUDIO_BYTES,
  touchMusicCache,
} from '../utils/ytmusic.js'
import { PREFETCH_TTL_MS, createPrefetchQueue } from '../utils/yt-prefetch.js'
import { perfRun, perfStage } from '../utils/perf.js'
import { responder, sendTracked } from '../utils/outgoing.js'
import { senderJid } from '../utils/roles.js'
import {
  beginSongRequest,
  clearPendingAction,
  finishSongRequest,
  isSongRequestCurrent,
  setPendingAction,
} from './kick.js'

export function songCaption(song) {
  const lines = [
    '╭━━━━━━━━━━━━━━━━━━╮',
    '   ✨ 🎵 𝐂𝐀𝐍𝐂𝐈𝐎𝐍 𝐄𝐍𝐂𝐎𝐍𝐓𝐑𝐀𝐃𝐀 🎵 ✨',
    '╰━━━━━━━━━━━━━━━━━━╯',
    '',
    `🎵  *${song.title}*`,
  ]

  if (song.artist) lines.push(`👤  ${song.artist}`)
  if (song.album) lines.push(`💿  ${song.album}`)
  if (song.duration > 0) lines.push(`⏱️  ${formatDuration(song.duration)}`)

  lines.push(
    '',
    '━━━━━━━━━━━━━━━━━━',
    '🌟  ¿Es esta la canción correcta?',
    '👉  Responde *sí* citando este mensaje (o menciona *@pixelbot*)',
    '🔄  *@pixelbot cambiala*  ⭐  *@pixelbot no*',
  )

  return lines.join('\n')
}

async function coverToJpeg(cover) {
  if (!cover) return null

  try {
    return await sharp(cover, { failOn: 'none' }).resize(500, 500, { fit: 'cover' }).jpeg().toBuffer()
  } catch (error) {
    console.log(`[WARN] No pude procesar la portada: ${error.message}`)
    return null
  }
}

// El audio descargado se convierte a MP3, pero el mimetype se decide por la
// firma real del archivo para no mentirle a WhatsApp si algún día cambia.
export function detectAudioMimetype(audio) {
  const data = Buffer.isBuffer(audio) ? audio : Buffer.from(audio || [])
  const starts = (offset, text) =>
    data.length >= offset + text.length &&
    data.subarray(offset, offset + text.length).toString('latin1') === text

  if (starts(0, 'OggS')) return 'audio/ogg; codecs=opus'
  if (starts(0, 'fLaC')) return 'audio/flac'
  if (starts(0, 'RIFF') && starts(8, 'WAVE')) return 'audio/wav'
  if (starts(4, 'ftyp')) return 'audio/mp4'
  if (data.length >= 4 && data.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm'
  if (starts(0, 'ID3')) return 'audio/mpeg'

  return 'audio/mpeg'
}

function audioExtension(mimetype) {
  if (String(mimetype).startsWith('audio/ogg')) return 'ogg'
  if (mimetype === 'audio/mp4') return 'm4a'
  if (mimetype === 'audio/wav') return 'wav'
  if (mimetype === 'audio/webm') return 'webm'
  if (mimetype === 'audio/flac') return 'flac'
  return 'mp3'
}

// El audio va solo: WhatsApp descarta en silencio los audios que llevan
// externalAdReply (y Baileys no lanza error, así que el respaldo nunca corría).
// La portada y los datos de la canción ya se mandaron en la tarjeta previa.
export function buildSongAudioContent(audio, song = {}) {
  return {
    audio,
    mimetype: detectAudioMimetype(audio),
    ptt: false,
    ...(song.duration > 0 ? { seconds: Math.round(song.duration) } : {}),
  }
}

// Resultado real del envío: solo 'audio' autoriza a decir que ahí va el audio.
export function songDeliveryText(outcome) {
  if (outcome === 'audio') return '✅ Listo, ahí va el audio.'
  if (outcome === 'document') {
    return '✅ Listo, te lo mandé como archivo porque WhatsApp no dejó enviarlo como audio.'
  }
  return 'Descargué la canción pero WhatsApp no me dejó enviarla. Intenta de nuevo en un rato.'
}

export async function deliverSongAudio({ send, audio, song = {}, options = {}, fileName }) {
  return deliverSongBundle({
    send,
    audio,
    song,
    options,
    fileName,
    // Sin tarjeta: el audio sale solo, como antes.
    buildCard: () => null,
  })
}

// Ancho maximo de la linea de artistas para que la tarjeta quede compacta.
export const ARTIST_MAX_CHARS = 38

export function clipArtist(artist) {
  const text = String(artist || '').trim()
  if (text.length <= ARTIST_MAX_CHARS) return text
  return `${text.slice(0, ARTIST_MAX_CHARS - 3).trimEnd()}...`
}

// Reproductor en texto estilo Hi-Fi Dark: cero emojis (WhatsApp los convierte
// en botones gigantes), bloques solidos y una linea vertical abierta a la
// derecha para que no se descuadre en el celular. Sin URLs: abriria una vista
// previa.
export function buildSongPlayerCard(song = {}) {
  const title = String(song.title || 'Canción').trim()
  const artist = clipArtist(song.artist)
  const duration = song.duration > 0 ? formatDuration(song.duration) : ''

  const lines = [
    '┃ *PIXELBOT MUSIC*  •  `HQ AUDIO`',
    '┃ ─────────────────────',
    `┃ *${title}*`,
  ]

  if (artist) lines.push(`┃ _${artist}_`)

  lines.push(
    '┃',
    `┃ \`0:00 ████░░░░${duration ? ` ${duration}` : ''}\``,
    '┃ `      |<<    ||    >>|      `',
  )

  return lines.join('\n')
}

// Copia de un mensaje ya enviado para citarlo (misma forma que requestQuote).
function quoteFromSent(message) {
  if (!message?.key?.id || !message.message) return null

  return {
    key: message.key,
    message: message.message,
    participant: message.participant,
    pushName: message.pushName,
  }
}

// Entrega de la cancion: primero la tarjeta (citando la peticion original) y
// luego el audio citando la tarjeta, para que queden pegados en el chat.
// Si la tarjeta no se puede construir o enviar, el audio sale como siempre.
export async function deliverSongBundle({
  send,
  audio,
  song = {},
  options = {},
  fileName,
  buildCard = buildSongPlayerCard,
}) {
  const content = buildSongAudioContent(audio, song)
  const documentName = fileName || `${song.title || 'cancion'}.${audioExtension(content.mimetype)}`

  let cardSent = false
  let cardError
  let audioOptions = options

  try {
    const card = await buildCard(song)

    if (card) {
      try {
        const sentCard = await perfStage('enviar tarjeta', () => send({ text: card }, options))
        const quote = quoteFromSent(sentCard)

        if (quote) {
          audioOptions = { ...options, quoted: quote }
          cardSent = true
        }
      } catch (error) {
        cardError = error
        console.log(`[WARN] No pude enviar la tarjeta de la cancion: ${error.message}`)
      }
    }
  } catch (error) {
    cardError = error
    console.log(`[WARN] No pude construir la tarjeta de la cancion: ${error.message}`)
  }

  try {
    await perfStage('enviar audio', () => send(content, audioOptions))
    return { outcome: 'audio', cardSent, cardError }
  } catch (error) {
    try {
      await send(
        { document: audio, mimetype: content.mimetype, fileName: documentName },
        audioOptions,
      )
      return { outcome: 'document', cardSent, cardError, error }
    } catch (documentError) {
      return { outcome: 'failed', cardSent, cardError, error, documentError }
    }
  }
}

// Cita de la petición original (no el "sí" con el que el usuario confirma).
export function songRequestQuoteOf(action) {
  const quote = action?.requestQuote
  return quote?.key?.id && quote.message ? quote : null
}

export function songReplyOptions(action) {
  const quote = songRequestQuoteOf(action)
  return quote ? { quoted: quote } : {}
}

// Copia del mensaje que pidió la canción, para citarlo al enviar el audio
// (no el "sí" con el que el usuario confirma).
function requestQuoteFrom(message) {
  if (!message?.key?.id || !message.message) return null

  return {
    key: message.key,
    message: message.message,
    participant: message.participant,
    pushName: message.pushName,
  }
}

// Respuestas de si/no sueltas (sin nombre de cancion). Sirven para no buscar
// canciones llamadas "si" cuando el usuario solo esta confirmando o cancelando.
function isBareReply(text) {
  const value = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

  return /^(si+|sip|sisas|claro|dale|ok|okis|okey|kay|vale|bueno|listo|aja|ague|yes|yep|yeah|no|nop|nel|cancela|cancelar)$/.test(
    value,
  )
}

// Manda portada + datos de la cancion y la pregunta de confirmacion (aun sin audio descargado).
// Devuelve el mensaje enviado (para guardar su id y reconocer la cita del usuario).
async function sendSongCard(sock, message, song, cover) {
  const jid = message?.key?.remoteJid
  if (!jid) return null

  const caption = songCaption(song)

  const coverJpeg = await coverToJpeg(cover)

  try {
    if (coverJpeg) {
      return await responder(
        sock,
        message,
        {
          image: coverJpeg,
          caption,
          mimetype: 'image/jpeg',
        },
        { command: 'yt' },
      )
    }
    return await responder(sock, message, { text: caption }, { command: 'yt' })
  } catch (error) {
    console.log(`[WARN] No pude enviar la portada de .yt: ${error.message}`)

    try {
      return await responder(sock, message, { text: caption }, { command: 'yt' })
    } catch (fallbackError) {
      console.log(`[ERROR] No pude enviar la info de .yt: ${fallbackError.message}`)
      return null
    }
  }
}

// Respaldo: aunque dos confirmaciones lleguen casi a la vez, el mismo video no
// se descarga dos veces para el mismo usuario en el mismo chat. La clave incluye
// chat y usuario, así que no bloquea a otros miembros del grupo.
const activeDownloads = new Set()

export function claimYtDownload(jid, sender, videoId) {
  const id = String(videoId || '').trim()
  if (!id) return ''

  const key = `${jid}:${sender}:${id}`
  if (activeDownloads.has(key)) return null

  activeDownloads.add(key)
  return key
}

export function releaseYtDownload(key) {
  if (key) activeDownloads.delete(key)
}

// Prefetch: la descarga empieza mientras el usuario lee la tarjeta. Una sola
// cancion a la vez, en la cola de musica (nunca en la de stickers) y con TTL de
// 5 min: si no se confirma, la cache borra el archivo.
const prefetchQueue = createPrefetchQueue({
  armTimer: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    timer.unref?.()
  },
})

function prefetchKey(info) {
  return `${info?.jid || ''}:${info?.sender || ''}`
}

export function startSongPrefetch({ info, url, duration = 0 } = {}) {
  const id = cacheKeyFor(url)
  if (!id) return null

  const entry = prefetchQueue.start(
    prefetchKey(info),
    async () => {
      const { runMusic } = await import('../utils/commands.js')
      return perfRun('yt-prefetch', () =>
        runMusic(() => downloadYtMusicAudio(url, { ttlMs: PREFETCH_TTL_MS, duration })),
      )
    },
    { ttlMs: PREFETCH_TTL_MS },
  )

  // Si nadie confirma, el rechazo del prefetch no debe quedar sin manejar.
  entry?.promise.catch(() => {})

  return entry ? { id, ...entry } : null
}

// Segundo paso: solo aqui se descarga el audio, despues del "sí" del usuario.
export async function executePendingYt(sock, message, action, reply) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  if (!action?.url) {
    await downloadAndSendYt(sock, message, action, reply)
    return
  }

  const videoId = action.song?.id || extractYoutubeVideoId(action.url) || action.url
  const downloadKey = claimYtDownload(jid, senderJid(message), videoId)

  if (downloadKey === null) {
    await reply('⏳ Ya estoy descargando esa canción para ti. Espera un momento.')
    return
  }

  try {
    await downloadAndSendYt(sock, message, action, reply)
  } finally {
    releaseYtDownload(downloadKey)
  }
}

async function downloadAndSendYt(sock, message, action, reply) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  // Los avisos citan la petición original de la canción, no el "sí".
  const sendOptions = { ...songReplyOptions(action), command: 'yt' }
  const replyToRequest = (text) =>
    sendOptions.quoted ? sendTracked(sock, jid, { text }, sendOptions) : reply(text)

  if (!action?.url) {
    await replyToRequest('Ya no encuentro esa canción. Vuelve a pedirla con .yt <nombre>.')
    return
  }

  await replyToRequest('⏳ Descargando el audio...')

  let audio

  try {
    // Si el prefetch lanzado al mostrar la tarjeta ya tiene el audio, solo se
    // espera ese envio. Su cache se alarga a 24 h porque el usuario confirmo.
    const prefetched = prefetchQueue.take(`${jid}:${senderJid(message)}`)

    if (prefetched) {
      try {
        ;({ audio } = await prefetched.promise)
        touchMusicCache(prefetched.id)
        console.log(`[YT] Prefetch reutilizado para ${prefetched.id}`)
      } catch (error) {
        // Una mezcla demasiado larga no mejora reintentando: se avisa y se corta.
        if (error.code === 'TOO_LARGE') throw error
        console.log(`[WARN] El prefetch de .yt fallo (${error.message}); descargo de nuevo.`)
      }
    }

    if (!audio) {
      // La musica tiene su propia cola: no espera detrás de un sticker.
      const { runMusic } = await import('../utils/commands.js')
      ;({ audio } = await perfRun('yt-download', () =>
        runMusic(() => downloadYtMusicAudio(action.url, { duration: action.song?.duration })),
      ))
    }
  } catch (error) {
    if (error.code === 'TOO_LARGE') {
      const maxMb = Math.round(MAX_AUDIO_BYTES / (1024 * 1024))
      await replyToRequest(`La cancion supera los ${maxMb} MB y no la puedo enviar.`)
      return
    }

    if (error.code === 'NO_RESULTS') {
      await replyToRequest('No encontré el audio de esa canción. Vuelve a pedirla con .yt <nombre>.')
      return
    }

    console.log(
      `[ERROR] No pude descargar la musica .yt (${error.code || 'SIN_CODIGO'}): ${error.message}`,
    )
    if (Array.isArray(error.attempts) && error.attempts.length > 0) {
      console.log(`[ERROR] Intentos de .yt: ${error.attempts.join(' || ')}`)
    }

    if (error.code === 'ENOENT' || /\bspawn\b.*\bENOENT\b/i.test(error.message)) {
      await replyToRequest('El descargador de música no está disponible en el servidor. Avisa al creador.')
      return
    }

    if (/\bffmpeg\b/i.test(error.message) && /\b(not found|no such|no instalado)\b/i.test(error.message)) {
      await replyToRequest('Falta ffmpeg en el servidor para convertir el audio. Avisa al creador.')
      return
    }

    await replyToRequest('No pude descargar el audio. Intenta de nuevo con .yt <nombre>.')
    return
  }

  const song = action.song || {}
  const result = await perfRun('yt-send', () =>
    deliverSongBundle({
      send: (content, options) => sendTracked(sock, jid, content, options),
      audio,
      song,
      options: sendOptions,
    }),
  )

  if (result.error) {
    console.log(`[ERROR] Descargue el audio .yt pero no pude enviarlo: ${result.error.message}`)
  }
  if (result.documentError) {
    console.log(
      `[ERROR] Tampoco pude enviar el audio .yt como archivo: ${result.documentError.message}`,
    )
  }

  // El texto depende del envío real: nunca se anuncia un audio que no salió.
  await replyToRequest(songDeliveryText(result.outcome))
}

export default {
  name: 'yt',
  usage: '.yt <nombre o link>',
  description:
    'Comando .yt: busca una canción en YouTube Music y envía su portada y datos (título, artista, álbum y duración), ' +
    'luego pide confirmación. El audio NO se descarga hasta que el usuario menciona a @pixelbot o responde citando la tarjeta. ' +
    'args: nombre de la canción O enlace; NO necesita link, basta el nombre para buscarla. ' +
    'SOLO úsala si el usuario pide música o audio de verdad (una canción, un artista, un tema, un mp3 o un enlace de YouTube/Spotify). ' +
    'PROHIBIDO invocarla por saludos, bienvenidas ("dame la bienvenida"), buenos días, ideas, consejos o charla normal: ' +
    'esos mensajes se contestan en texto con tu personalidad, sin buscar nada. ' +
    'Mencionar *@pixelbot* (solo, o con "sí"/"ok"/👍) o responder citando la tarjeta con "sí" descarga y envía el audio; ' +
    '"@pixelbot cambiala" pide otra canción, "@pixelbot no" cancela y "@pixelbot <nombre o link>" busca otra canción. ' +
    'Un "sí"/"ok" sin mencionar al bot ni citar la tarjeta se ignora para no confundirlo con charla normal.',

  async run(ctx) {
    const query = ctx.argsText.trim()

    if (!query) {
      await ctx.reply('Escribe el nombre de la cancion o pega un link. Ejemplo: .yt Bohemian Rhapsody')
      return
    }

    // La IA a veces manda saludos o bienvenidas a esta herramienta ("dame la
    // bienvenida bro"): eso no es musica. Se le devuelve la pista al modelo para
    // que conteste como charla normal en vez de buscar una cancion inexistente.
    if (ctx.viaAI && isSmallTalkRequest(query)) {
      await ctx.reply(
        'No busqué ninguna canción: el mensaje es un saludo o charla normal, no una petición de música. ' +
        'Responde de forma natural con tu personalidad, sin hablar de canciones ni de comandos.',
      )
      return
    }

    // Un "sí"/"no" suelto no es el nombre de una cancion. Si alguien responde
    // citando la tarjeta cuando la confirmacion ya venció, no busques un tema
    // llamado "si": pide que repita el nombre.
    if (ctx.viaAI && isBareReply(query)) {
      await ctx.reply('Para descargar una canción dime cuál: *.yt <nombre o link>*.')
      return
    }

    const info = { jid: ctx.jid, sender: senderJid(ctx.message) }
    // Generación de esta búsqueda: si llega otra petición del mismo usuario, la
    // vieja deja de ser válida aunque termine después.
    const generation = beginSongRequest(info)

    try {
      let result
      try {
        // Primer paso: solo metadata y portada. Aun no se baja ningun audio.
        result = await perfRun('yt-search', () => fetchYtMusicSong(query))
      } catch (error) {
        if (!isSongRequestCurrent(info, generation)) return

        if (error.code === 'NO_RESULTS') {
          await ctx.reply(`No encontre musica en YouTube Music para "${query}".`)
          return
        }

        console.log(`[ERROR] No pude buscar la musica de YouTube Music: ${error.message}`)
        await ctx.reply('No pude buscar la cancion. Revisa el nombre o actualiza yt-dlp con "yt-dlp -U".')
        return
      }

      if (!isSongRequestCurrent(info, generation)) return

      const { song, cover, url } = result
      const sent = await sendSongCard(ctx.sock, ctx.message, song, cover)

      if (!sent) {
        if (!isSongRequestCurrent(info, generation)) return
        clearPendingAction(info)
        await ctx.reply('No pude enviar la información de la canción. Intenta de nuevo.')
        return
      }

      // La descarga arranca ya, mientras el usuario lee la tarjeta. Si no
      // confirma en 5 min, la entrada y su archivo se descartan.
      startSongPrefetch({ info, url, duration: song.duration })

      // Se guarda el id de la tarjeta para reconocer el "sí" aunque el usuario la
      // responda sin mencionar al bot. La cancion se mantiene mas tiempo que una
      // expulsion porque el usuario puede tardar en decidir.
      setPendingAction(info, {
        type: 'yt',
        query,
        song,
        cover,
        url,
        cardId: sent?.key?.id || null,
        requestQuote: requestQuoteFrom(ctx.message),
        generation,
        ttlMs: 15 * 60 * 1000,
      })
    } finally {
      finishSongRequest(info, generation)
    }
  },
}
