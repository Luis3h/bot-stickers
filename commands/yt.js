import sharp from 'sharp'
import { isSmallTalkRequest } from '../utils/intent.js'
import { downloadYtMusicAudio, extractYoutubeVideoId, fetchYtMusicSong, formatDuration, MAX_AUDIO_BYTES } from '../utils/ytmusic.js'
import { responder } from '../utils/outgoing.js'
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
      return await responder(sock, message, {
        image: coverJpeg,
        caption,
        mimetype: 'image/jpeg',
      })
    }
    return await responder(sock, message, { text: caption })
  } catch (error) {
    console.log(`[WARN] No pude enviar la portada de .yt: ${error.message}`)

    try {
      return await responder(sock, message, { text: caption })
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

  if (!action?.url) {
    await reply('Ya no encuentro esa canción. Vuelve a pedirla con .yt <nombre>.')
    return
  }

  await reply('⏳ Descargando el audio...')

  let audio

  try {
    // Se usa el mismo limite de descargas pesadas que el comando .yt.
    const { runHeavy } = await import('../utils/commands.js')
    ;({ audio } = await runHeavy(() => downloadYtMusicAudio(action.url)))
  } catch (error) {
    if (error.code === 'TOO_LARGE') {
      const maxMb = Math.round(MAX_AUDIO_BYTES / (1024 * 1024))
      await reply(`La cancion supera los ${maxMb} MB y no la puedo enviar.`)
      return
    }

    if (error.code === 'NO_RESULTS') {
      await reply('No encontré el audio de esa canción. Vuelve a pedirla con .yt <nombre>.')
      return
    }

    console.log(
      `[ERROR] No pude descargar la musica .yt (${error.code || 'SIN_CODIGO'}): ${error.message}`,
    )
    if (Array.isArray(error.attempts) && error.attempts.length > 0) {
      console.log(`[ERROR] Intentos de .yt: ${error.attempts.join(' || ')}`)
    }

    if (error.code === 'ENOENT' || /\bspawn\b.*\bENOENT\b/i.test(error.message)) {
      await reply('El descargador de música no está disponible en el servidor. Avisa al creador.')
      return
    }

    if (/\bffmpeg\b/i.test(error.message) && /\b(not found|no such|no instalado)\b/i.test(error.message)) {
      await reply('Falta ffmpeg en el servidor para convertir el audio. Avisa al creador.')
      return
    }

    await reply('No pude descargar el audio. Intenta de nuevo con .yt <nombre>.')
    return
  }

  const song = action.song || {}
  const content = {
    audio,
    mimetype: 'audio/mpeg',
    ptt: false,
    ...(song.duration > 0 ? { seconds: Math.round(song.duration) } : {}),
  }

  try {
    await responder(sock, message, content)
  } catch (error) {
    console.log(`[ERROR] Descargue el audio .yt pero no pude enviarlo: ${error.message}`)

    // Si WhatsApp rechaza el audio (p. ej. por tamaño o por el cliente), se
    // intenta como documento para no perder la cancion ya descargada.
    try {
      await responder(sock, message, {
        document: audio,
        mimetype: 'audio/mpeg',
        fileName: `${song.title || 'cancion'}.mp3`,
      })
      await reply('✅ Listo, te lo mandé como archivo porque WhatsApp no dejó enviarlo como audio.')
    } catch (documentError) {
      console.log(`[ERROR] Tampoco pude enviar el audio .yt como archivo: ${documentError.message}`)
      await reply('Descargué la canción pero WhatsApp no me dejó enviarla. Intenta de nuevo en un rato.')
    }
    return
  }

  await reply('✅ Listo, ahí va el audio.')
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
        result = await fetchYtMusicSong(query)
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
        generation,
        ttlMs: 15 * 60 * 1000,
      })
    } finally {
      finishSongRequest(info, generation)
    }
  },
}
