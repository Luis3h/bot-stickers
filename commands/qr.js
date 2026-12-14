import { downloadMedia, resolveMedia } from '../utils/media.js'
import { createStickerMedia } from '../utils/stickers.js'
import { MAX_CHARS, parseQrArgs, renderQr } from '../utils/qr-styler.js'

const USAGE =
  '.qr [estilo] [sticker] [--titulo "TEXTO"] <texto>\n' +
  'Sin estilo genera un QR clásico. Estilos: ig|insta, neon|dark, circular, liquid, degradado, foto, azul, verde, badge|scanme, memphis|arte, 3d|relieve, app|invertido, mosaic|pixel, hexagono|hex, visor|hud, cyber|glitch, oro|gold, punteado|dots, mancha|blob, sombra|shadow, tech|blueprint, bicolor|duo\n' +
  'Ejemplos: .qr https://ejemplo.com | .qr circular hola | .qr visor https://ejemplo.com | .qr bicolor https://ejemplo.com sticker'

const STYLE_LABELS = {
  classic: 'clásico',
  ig: 'Instagram',
  liquid: 'líquido',
  degradado: 'degradado',
  circular: 'circular',
  foto: 'con foto',
  azul: 'azul',
  verde: 'verde',
  neon: 'neón',
  badge: 'insignia',
  memphis: 'memphis',
  '3d': '3D',
  app: 'app',
  mosaic: 'mosaico',
  hexagono: 'hexágonos',
  visor: 'visor',
  cyber: 'cyber',
  oro: 'oro',
  punteado: 'punteado',
  mancha: 'mancha',
  sombra: 'sombra',
  tech: 'tech',
  bicolor: 'bicolor',
}

async function imageFromMessage(ctx) {
  try {
    const media = resolveMedia(ctx.message?.message)
    if (!media || media.kind !== 'image') return null
    return await downloadMedia(media.target)
  } catch (error) {
    console.log(`[WARN] .qr no pudo descargar la imagen: ${error.message}`)
    return null
  }
}

async function profilePicture(ctx) {
  const jid = ctx.message?.key?.participant || ctx.jid

  try {
    const url = await ctx.sock.profilePictureUrl(jid, 'image')
    if (!url) return null

    const response = await fetch(url)
    if (!response.ok) return null

    return Buffer.from(await response.arrayBuffer())
  } catch {
    return null
  }
}

export default {
  name: 'qr',
  usage: USAGE,
  description: `Genera un QR clásico o con diseños modernos y personalizables (máximo ${MAX_CHARS} caracteres).`,

  async run(ctx) {
    const parsed = parseQrArgs(ctx.argsText)

    if (!parsed.text) {
      await ctx.reply(`Escribe el texto o enlace que quieres convertir en QR.\nUso: ${USAGE}`)
      return
    }

    if (parsed.text.length > MAX_CHARS) {
      await ctx.reply(`El texto es muy largo: ${parsed.text.length} caracteres (máximo ${MAX_CHARS}).`)
      return
    }

    const image = await imageFromMessage(ctx)
    let style = parsed.style
    let backgroundImage = null
    let logoImage = null

    if (style === 'foto') {
      // La imagen citada/adjunta manda; si no hay, se usa la foto de perfil.
      backgroundImage = image || (await profilePicture(ctx))
      if (!backgroundImage) style = 'classic'
    } else if (image) {
      logoImage = image
    }

    try {
      const png = await renderQr({
        text: parsed.text,
        style,
        platform: parsed.platform,
        explicitStyle: parsed.explicitStyle,
        logoImage,
        backgroundImage,
        title: parsed.explicitTitle ? parsed.title : null,
      })

      if (parsed.sticker) {
        const sticker = await createStickerMedia(png)
        await ctx.send(sticker, { quoted: ctx.message })
        return
      }

      const label = STYLE_LABELS[style] || style
      const note = parsed.style === 'foto' && !backgroundImage ? ' (sin imagen, usé el QR clásico)' : ''
      await ctx.send({
        image: png,
        caption: `QR ${label} · ${parsed.text.length} caracteres${note}`,
      })
    } catch (error) {
      console.log(`[ERROR] Fallo .qr: ${error.message}`)
      await ctx.reply('No pude generar el QR. Intenta con otro texto.')
    }
  },
}
