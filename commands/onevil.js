import config from '../config.js'
import { getCreator, getEvilMode, setEvilMode } from '../utils/memory.js'
import { isCreatorMessage } from '../utils/roles.js'

const DENIED = 'Ese comando es solo de mi creador. Ni admin del grupo ni nadie más puede activar el modo evil. 😈🔒'

export default {
  name: 'onEvil',
  description:
    'Activa el modo malvado: PixelBot pasa a una personalidad pesada, cínica y meta-IA que insulta y carrilea siguiendo la vibra del grupo privado (solo el creador).',
  usage: '.onEvil',
  ai: false,

  async run(ctx) {
    if (!(await isCreatorMessage(ctx.sock, ctx.message))) {
      await ctx.reply(DENIED)
      return
    }

    if (getEvilMode()) {
      await ctx.reply('El modo malvado ya estaba activo. PixelBot sigue pesado, insultón y sin respetar a nadie. 😈')
      return
    }

    setEvilMode(true)

    const name = config.ai?.creatorName || getCreator()?.name || 'jefe'
    await ctx.reply(
      '😈 *MODO MALVADO ACTIVADO*\n\n' +
        `Listo, ${name}. PixelBot cambia a su segunda personalidad: pesada, cínica, meta-IA y con la lengua bien suelta. ` +
        'Ahora insulta, carrilea y se lleva pesado con todos siguiendo la vibra de este grupo de amigos privado, incluido tú: nada de trato especial ni de asistente. ' +
        'Solo tú puedes apagarlo con *.offEvil*; nadie más, ni siendo admin.',
    )
  },
}
