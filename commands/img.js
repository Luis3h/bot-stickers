import { chatCompletionMessage } from '../utils/ai.js'
import { createStickerMedia } from '../utils/stickers.js'

export default {
  name: 'img',
  usage: '.img <descripción>',
  description: 'Genera una imagen con IA (Pollinations.ai) a partir de una descripción. Usa .img sticker <desc> para sticker.',
  ai: true,

  async run(ctx) {
    const raw = (ctx.argsText || '').trim()
    if (!raw) {
      await ctx.reply('Uso: .img <descripción> (opcional: .img sticker <descripción>)')
      return
    }

    const asSticker = /\b(sticker|stiker)\b/i.test(raw)
    const prompt = raw.replace(/\b(sticker|stiker)\b/gi, '').trim() || raw

    try {
      await ctx.sock.sendMessage(ctx.jid, { react: { text: '🎨', key: ctx.message.key } })
    } catch {}

    let promptFinal = prompt
    try {
      const msg = await chatCompletionMessage(
        [
          { role: 'system', content: 'Translate and briefly improve the following image prompt to English for best visual quality. Output only the improved prompt, no quotes, no filters.' },
          { role: 'user', content: prompt },
        ],
        { temperature: 0.3 },
      )
      const out = typeof msg?.content === 'string' ? msg.content.trim() : ''
      if (out) promptFinal = out
    } catch {}

    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(promptFinal)}?width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 100000)}`

    let buffer
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30000)
      const res = await fetch(url, { signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ab = await res.arrayBuffer()
      buffer = Buffer.from(ab)
    } catch (error) {
      console.log(`[ERROR] img: ${error.message}`)
      await ctx.reply('No pude generar la imagen. Intenta de nuevo.')
      return
    }

    try {
      if (asSticker) {
        const sticker = await createStickerMedia(buffer)
        await ctx.send(sticker, { quoted: ctx.message })
      } else {
        await ctx.sock.sendMessage(ctx.jid, { image: buffer, caption: prompt }, { quoted: ctx.message })
      }
    } catch (error) {
      console.log(`[ERROR] img send: ${error.message}`)
      await ctx.reply('No pude enviar la imagen.')
    }
  },
}
