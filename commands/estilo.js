import { getStyleProfile } from '../utils/style.js'

export default {
  name: 'estilo',
  description: 'Muestra el estilo que la IA ha aprendido del chat.',
  usage: '.estilo',
  ai: false,

  async run(ctx) {
    const profile = getStyleProfile()
    const stats = profile.stats || {}
    if (!stats.messages) {
      await ctx.reply('Todavía no he aprendido el estilo del chat. Hablen normal y lo voy copiando poco a poco.')
      return
    }

    const emojis = (profile.commonEmojis || []).slice(0, 8).map((e) => e.value).join(' ') || 'ninguno todavía'
    const expr = (profile.commonExpressions || []).slice(0, 10).map((e) => e.value).join(', ') || 'ninguna todavía'
    const notes = (profile.notes || []).map((n) => `- ${n}`).join('\n') || '- sin notas'

    await ctx.reply(
      [
        '🧠 *Estilo aprendido del chat*',
        '',
        `Mensajes aprendidos: *${stats.messages}*`,
        `Promedio de largo: *${stats.avgLength}* caracteres`,
        `Minúsculas: *${Math.round((stats.lowercaseRate || 0) * 100)}%*`,
        `Emojis: *${Math.round((stats.emojiRate || 0) * 100)}%*`,
        `Risas (jaja/xd): *${Math.round((stats.laughRate || 0) * 100)}%*`,
        '',
        `Emojis frecuentes: ${emojis}`,
        `Expresiones frecuentes: ${expr}`,
        '',
        '*Notas*',
        notes,
        '',
        'Para reiniciar (solo creador): *.reset*',
      ].join('\n'),
    )
  },
}
