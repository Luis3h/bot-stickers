import {
  classifyContent,
  downloadMedia,
  getQuotedMessage,
  resolveMedia,
} from '../utils/media.js'
import {
  buildSoundSticker,
  buildStaticSoundSticker,
  sendSoundSticker,
} from '../utils/soundsticker.js'
import { saveSticker } from '../utils/storage.js'
import { hasStickerIntent } from '../utils/intent.js'
import {
  MAX_VIDEO_BYTES as MAX_YOUTUBE_BYTES,
  downloadYouTubeVideo,
  extractYouTubeUrl,
} from '../utils/youtube.js'
import {
  MAX_VIDEO_BYTES as MAX_TIKTOK_BYTES,
  downloadTikTokVideo,
  extractTikTokUrl,
} from '../utils/tiktok.js'
import { parseStickerArgs } from '../utils/stickerargs.js'
import { perfRun, perfStage } from '../utils/perf.js'

const HELP =
  'Con .ss puedes: responder a un video, pasar un enlace de YouTube o TikTok, responder a un audio y adjuntar una foto, o responder a una foto y enviar un audio con .ss. Video: se intenta la duracion completa; si no cabe con buena calidad y el video no repite un tramo, se conserva el mayor tramo posible a calidad normal (el audio sigue completo). Si el video repite el mismo tramo en bucle, el sticker usa solo la intro + un ciclo (WhatsApp lo repite) y el audio se mantiene completo (bajo el limite de ~950 KB que reproduce WhatsApp). Si el bucle global no aparece pero el cuerpo repite su ciclo aunque cambien boca o texto, se usa solo ese sub-ciclo y el audio sigue completo. Con -c (o "completo"/"entero") se prioriza la duracion completa aunque baje mucho la calidad. Puedes elegir segundos: ".ss 10" (del segundo 10 al final) o ".ss 10 20" / ".ss 10-20" / ".ss 10:20" (del 10 al 20). Foto + audio: max 4 min.'

// -c (o "completo"/"entero") prioriza conservar el video completo (hasta 128 px /
// 4 fps) antes de recortarlo a 30 s. Se puede escribir en cualquier posicion.

function logError(what, error) {
  console.log(`[ERROR] ${what}: ${error.message}`)
}

// Enlace directo: se descarga el video y se convierte igual que un video citado.
function findVideoLink(text) {
  const value = String(text || '')
  if (!value) return null

  const youtube = extractYouTubeUrl(value)
  if (youtube) return { site: 'YouTube', url: youtube, maxBytes: MAX_YOUTUBE_BYTES }

  const tiktok = extractTikTokUrl(value)
  if (tiktok) return { site: 'TikTok', url: tiktok, maxBytes: MAX_TIKTOK_BYTES }

  return null
}

function withoutLinks(text) {
  return String(text || '')
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Si ademas del enlace escriben un nombre ("... mi sticker"), se usa para guardarlo;
// las frases que solo describen el pedido ("hazlo sticker") no son un nombre.
function saveNameFrom(text) {
  const rest = withoutLinks(text)
  if (!rest) return ''
  if (hasStickerIntent(rest) || /\b(video|enlace|link|youtube|tiktok)\b/i.test(rest)) return ''
  return rest
}

async function downloadLinkVideo(link) {
  return link.site === 'TikTok' ? downloadTikTokVideo(link.url) : downloadYouTubeVideo(link.url)
}

async function handleLink(ctx, link, saveName, prioritizeDuration, range) {
  let video
  try {
    video = await perfStage('download', () => downloadLinkVideo(link), { site: link.site })
  } catch (error) {
    if (error.code === 'BAD_URL') {
      await ctx.reply('Ese enlace no parece ser de YouTube ni de TikTok.')
      return
    }

    if (error.code === 'TOO_LARGE') {
      const maxMb = Math.round(link.maxBytes / (1024 * 1024))
      await ctx.reply(`El video supera los ${maxMb} MB y no lo puedo convertir en sticker.`)
      return
    }

    logError(`No pude descargar el video de ${link.site} para .ss`, error)
    await ctx.reply(
      `No pude descargar el video de ${link.site}. Revisa el enlace o actualiza yt-dlp con "yt-dlp -U".`,
    )
    return
  }

  await stickerFromVideo(ctx, video, saveName, prioritizeDuration, range)
}

async function stickerFromVideo(ctx, video, saveName, prioritizeDuration, range) {
  let parts
  try {
    parts = await perfStage('build', () =>
      buildSoundSticker(video, {
        prioritizeDuration,
        start: range?.start,
        end: range?.end,
      }),
    )
  } catch (error) {
    if (error.code === 'BAD_RANGE') {
      await ctx.reply('Ese rango de segundos no sirve: el inicio debe estar dentro del video y ser menor que el final.')
      return
    }

    if (error.code === 'NO_VIDEO') {
      await ctx.reply('Ese archivo no es un video. Responde a un video con .ss.')
      return
    }

    if (error.code === 'STICKER_TOO_BIG' || error.code === 'AUDIO_TOO_BIG') {
      await ctx.reply('No pude reducir el sticker al limite de peso de WhatsApp.')
      return
    }

    logError('No pude crear el sticker con sonido', error)
    await ctx.reply('No pude crear el sticker con sonido. Intenta con otro video.')
    return
  }

  if (saveName) {
    const result = await perfStage('save', () => saveSticker(saveName, parts.sticker))
    if (!result.ok) {
      await ctx.reply(result.error)
      return
    }
  }

  try {
    await perfStage('send', () =>
      sendSoundSticker(ctx.sock, ctx.jid, parts, { quoted: ctx.message }),
    )
  } catch (error) {
    logError('No pude enviar el sticker con sonido', error)
    await ctx.reply('No pude enviar el sticker con sonido. Intenta de nuevo.')
    return
  }

  if (saveName) {
    await ctx.send({ text: `Sticker "${saveName}" guardado.` })
  }
}

async function handleVideo(ctx, target, saveName, prioritizeDuration, range) {
  let video
  try {
    video = await perfStage('download', () => downloadMedia(target))
  } catch (error) {
    logError('No pude descargar el video para .ss', error)
    await ctx.reply('No pude descargar el video. Intenta de nuevo.')
    return
  }

  await stickerFromVideo(ctx, video, saveName, prioritizeDuration, range)
}

async function handlePhotoAudio(ctx, imageTarget, audioTarget) {
  let image
  let audio
  try {
    ;[image, audio] = await perfStage('download', () =>
      Promise.all([
        downloadMedia(imageTarget),
        downloadMedia(audioTarget),
      ]),
    )
  } catch (error) {
    logError('No pude descargar la foto o el audio para .ss', error)
    await ctx.reply('No pude descargar la foto o el audio. Intenta de nuevo.')
    return
  }

  let parts
  try {
    parts = await perfStage('build', () => buildStaticSoundSticker(image, audio))
  } catch (error) {
    if (error.code === 'NO_AUDIO') {
      await ctx.reply('Ese archivo no tiene audio utilizable para el sticker.')
      return
    }

    if (error.code === 'NO_DURATION') {
      await ctx.reply('No pude leer la duracion del audio. Prueba con otro.')
      return
    }

    if (error.code === 'STICKER_TOO_BIG' || error.code === 'AUDIO_TOO_BIG') {
      await ctx.reply('No pude reducir el sticker al limite de peso de WhatsApp.')
      return
    }

    logError('No pude crear el sticker con foto y audio', error)
    await ctx.reply('No pude crear el sticker con la foto y el audio. Intenta de nuevo.')
    return
  }

  try {
    await perfStage('send', () =>
      sendSoundSticker(ctx.sock, ctx.jid, parts, { quoted: ctx.message }),
    )
  } catch (error) {
    logError('No pude enviar el sticker con foto y audio', error)
    await ctx.reply('No pude enviar el sticker con foto y audio. Intenta de nuevo.')
  }
}

async function runSs(ctx) {
  const { argsText, prioritizeDuration, start, end } = parseStickerArgs(ctx.argsText)
  const range = start == null && end == null ? null : { start, end }

  const link = findVideoLink(argsText)
  if (link) {
    await handleLink(ctx, link, saveNameFrom(argsText), prioritizeDuration, range)
    return
  }

  const media = resolveMedia(ctx.message.message)
  const quoted = getQuotedMessage(ctx.message.message)
  const quotedKind = classifyContent(quoted?.message)
  const directKind = media?.kind

  if (directKind === 'video') {
    await handleVideo(ctx, media.target, argsText, prioritizeDuration, range)
    return
  }

  if (quotedKind === 'video' && !directKind) {
    await handleVideo(ctx, quoted, argsText, prioritizeDuration, range)
    return
  }

  if (directKind === 'image' && quotedKind === 'audio') {
    await handlePhotoAudio(ctx, media.target, quoted)
    return
  }

  if (directKind === 'audio' && quotedKind === 'image') {
    await handlePhotoAudio(ctx, quoted, media.target)
    return
  }

  await ctx.reply(HELP)
}

export default {
  name: 'ss',
  usage: '.ss [-c|completo] [inicio [fin]] [nombre]',
  description:
    'Crea un sticker animado CON SONIDO. Acepta un enlace de YouTube o TikTok en argsText (lo descarga y lo convierte), o opera sobre el mensaje actual o el citado: responder a un video; o foto + audio; o audio + foto. argsText opcional (sin enlace): nombre para guardar el sticker. Si el video repite el mismo tramo en bucle, se codifica solo la intro + un ciclo y el audio se conserva completo. Si no cabe entero con buena calidad, conserva el mayor tramo posible a calidad normal (el audio sigue completo); con -c fuerza la duracion completa aunque baje mucho la calidad. Con inicio/fin en segundos se recorta ese tramo; si solo se da inicio, va hasta el final.',

  async run(ctx) {
    await perfRun('ss', () => runSs(ctx))
  },
}
