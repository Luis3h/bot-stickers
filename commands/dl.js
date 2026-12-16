import {
  MAX_DOCUMENT_BYTES,
  downloadMedia,
  extractDownloadUrl,
} from '../utils/downloader.js'

// WhatsApp acepta video/imagen/audio normales hasta ~16 MB; por encima se
// manda como documento (hasta el limite de descarga).
const MAX_WHATSAPP_MEDIA = 16 * 1024 * 1024
const MAX_FILES = 5

const HELP =
  'Pega un enlace publico de YouTube, TikTok, Pinterest, Facebook, X o Instagram. ' +
  'Ejemplo: .dl https://x.com/NASA/status/...'

function mimetypeFor(file) {
  const ext = String(file.ext || '').toLowerCase()

  if (file.kind === 'video') return 'video/mp4'
  if (file.kind === 'audio') {
    if (ext === 'mp3') return 'audio/mpeg'
    if (ext === 'ogg' || ext === 'opus') return 'audio/ogg'
    return 'audio/mp4'
  }
  if (file.kind === 'image') {
    if (ext === 'png') return 'image/png'
    if (ext === 'webp') return 'image/webp'
    if (ext === 'gif') return 'image/gif'
    return 'image/jpeg'
  }

  return 'application/octet-stream'
}

function contentFor(file, site, forceDocument = false) {
  const mimetype = mimetypeFor(file)

  if (!forceDocument && file.bytes <= MAX_WHATSAPP_MEDIA) {
    if (file.kind === 'video') return { video: file.buffer, mimetype }
    if (file.kind === 'image') return { image: file.buffer, mimetype }
    if (file.kind === 'audio') return { audio: file.buffer, mimetype }
  }

  return {
    document: file.buffer,
    mimetype,
    fileName: `pixelbot-${site.toLowerCase()}-${Date.now()}.${file.ext || 'bin'}`,
  }
}

function messageFor(error, site) {
  switch (error.code) {
    case 'BAD_URL':
      return 'Ese enlace no es de una plataforma soportada.'
    case 'TOO_LARGE':
      return `El archivo supera el limite de ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))} MB.`
    case 'NEEDS_LOGIN':
      return `No pude descargar de ${site}: el enlace pide iniciar sesion o cookies. Prueba con contenido publico.`
    case 'NO_MEDIA':
      return `Ese enlace de ${site} no contiene un video, audio o imagen descargable.`
    case 'TIMEOUT':
      return site === 'Pinterest'
        ? 'Pinterest no respondio a tiempo. Prueba de nuevo o con otro pin publico.'
        : 'La descarga tardo demasiado. Intenta con un enlace mas corto.'
    default:
      return `No pude descargar el enlace de ${site}. Revisa que sea publico e intenta de nuevo.`
  }
}

export default {
  name: 'dl',
  usage: '.dl <enlace> [documento]',
  description:
    'Descarga un enlace publico y envia el medio tal cual: video, audio o imagenes. Acepta YouTube, TikTok, Pinterest, Facebook, X e Instagram; en Pinterest y X tambien bajas fotos. Agrega "documento" para forzar el envio como archivo. args: enlace.',

  async run(ctx) {
    const found = extractDownloadUrl(ctx.argsText)

    if (!found) {
      await ctx.reply(HELP)
      return
    }

    await ctx.reply(`Descargando de ${found.site}...`)

    let result
    try {
      result = await downloadMedia(found.url, {
        maxBytes: MAX_DOCUMENT_BYTES,
        maxFiles: MAX_FILES,
      })
    } catch (error) {
      console.log(`[ERROR] No pude descargar de ${found.site}: ${error.message}`)
      await ctx.reply(messageFor(error, found.site))
      return
    }

    const quoted = { quoted: ctx.message }
    const forceDocument = /\b(documento|doc|archivo)\b/i.test(ctx.argsText)

    for (const file of result.files) {
      await ctx.send(contentFor(file, result.site, forceDocument), quoted)
    }
  },
}
