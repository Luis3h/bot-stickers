import config from '../config.js'
import { getCreator, getEvilMode, setEvilMode } from '../utils/memory.js'
import { isCreatorMessage } from '../utils/roles.js'

const DENIED = 'Ese comando es solo de mi creador. Ni admin del grupo ni nadie más puede desactivar el modo evil. 🔒'

export default {
  name: 'offEvil',
  description:
    'Desactiva el modo malvado para todos y devuelve a PixelBot a su personalidad normal, sin insultos ni carrilla pesada, incluido el creador (comando solo del creador).',
  usage: '.offEvil',
  ai: false,

  async run(ctx) {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) {
      await ctx.reply(DENIED)
      return
    }

    const wasActive = getEvilMode()
    // Se ejecuta siempre, incluso si ya estaba apagado: asi tambien se corta
    // el historial viejo de una sesion Evil anterior que quedo sin marcar.
    setEvilMode(false)

    if (!wasActive) {
      await ctx.reply(
        'El modo malvado ya estaba apagado. PixelBot sigue con su personalidad normal y ya corté el historial pesado anterior. 🙂',
      )
      return
    }

    const name = config.ai?.creatorName || getCreator()?.name || 'jefe'
    await ctx.reply(
      '😇 *MODO MALVADO DESACTIVADO*\n\n' +
        `Listo, ${name}. PixelBot vuelve a su personalidad normal: amigable, relajado y conversacional, sin insultos, sarcasmo pesado ni carrilla, y eso aplica a todos por igual. ` +
        'También corté el historial de respuestas anteriores del modo malvado para que no arrastre ese tono. ' +
        'Si quieres que vuelva a ser el pesado insufrible, manda *.onEvil*.',
    )
  },
}
