import QRCode from 'qrcode'

const MAX_CHARS = 800

export default {
  name: 'qr',
  usage: '.qr <texto>',
  description: `Genera un codigo QR en imagen para el texto dado (maximo ${MAX_CHARS} caracteres).`,

  async run(ctx) {
    const text = String(ctx.argsText || '').trim()
    if (!text) {
      await ctx.reply('Escribe el texto o enlace que quieres convertir en QR. Ejemplo: .qr https://ejemplo.com')
      return
    }
    if (text.length > MAX_CHARS) {
      await ctx.reply(`El texto es muy largo: ${text.length} caracteres (maximo ${MAX_CHARS}).`)
      return
    }

    try {
      const image = await QRCode.toBuffer(text, {
        type: 'png',
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 512,
      })
      await ctx.send({ image, caption: `QR generado (${text.length} caracteres)` })
    } catch (error) {
      console.log(`[ERROR] Fallo .qr: ${error.message}`)
      await ctx.reply('No pude generar el QR. Intenta con otro texto.')
    }
  },
}
