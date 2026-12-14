import { findParticipant, groupMetadata } from '../utils/roles.js'

function normJid(value) {
  return String(value || '').split('@')[0].split(':')[0].trim()
}

function pickName(participant, jid) {
  const name = String(participant?.notify || participant?.name || participant?.verifiedName || '').trim()
  if (name && !/^\d{8,}$/.test(name)) return name
  const phone = String(participant?.phoneNumber || participant?.id || jid || '').split('@')[0].split(':')[0]
  return phone || 'Alguien'
}

function mentionTag(jid) {
  const n = normJid(jid)
  return n ? `@${n}` : ''
}

function toMentionJid(jid) {
  const raw = String(jid || '').trim()
  if (!raw) return null
  if (raw.includes('@')) return raw
  const n = normJid(raw)
  return n ? `${n}@s.whatsapp.net` : null
}

const DARES = [
  'manda un audio cantando 5 segundos 🎤',
  'cuenta un chisme (leve) 👀',
  'pon tu última foto de galería (si te animas) 📸',
  'escribe tu opinión más polémica en una frase 🌶️',
  'mándale un sticker al que tengas arriba en el chat',
  'di la verdad: ¿a qué hora te dormiste ayer? 😴',
  'confiesa tu gusto culposo musical 🎶',
  'habla con pura letra "a" por el siguiente mensaje',
  'deja que el grupo elija tu próxima foto de perfil por 10 min (o nel) 😈',
  'cuenta la última mentira piadosa que dijiste',
  'manda un emoji que te describa hoy',
  'di quién del grupo aguanta más la fiesta 🍻',
]

const SPINS = [
  'la ruleta giró y se detuvo en...',
  'ánimas que giren... y cayó en...',
  'la tómbola sagrada señala a...',
  'sin llorar, le tocó a...',
]

export default {
  name: 'ruleta',
  usage: '.ruleta [reto]',
  description: 'Elige a alguien del grupo al azar (y opcionalmente le pone un reto).',

  async run(ctx) {
    if (!ctx.jid.endsWith('@g.us')) {
      await ctx.reply('La ruleta solo jala en grupos.')
      return
    }

    const meta = await groupMetadata(ctx.sock, ctx.jid)
    const participants = Array.isArray(meta?.participants) ? meta.participants : []
    if (!participants.length) {
      await ctx.reply('No pude leer los miembros del grupo.')
      return
    }

    const pool = participants.filter((p) => p?.id && !String(p.id).endsWith('@lid'))
    const candidates = pool.length ? pool : participants
    const picked = candidates[Math.floor(Math.random() * candidates.length)]
    const jid = picked?.phoneNumber || picked?.id || ''
    const name = pickName(picked, jid)
    const mention = toMentionJid(jid)

    const mode = String(ctx.argsText || '').trim().toLowerCase()
    const wantsDare = !mode || ['reto', 'dare', 'castigo', 'juego'].includes(mode)
    const dare = wantsDare ? DARES[Math.floor(Math.random() * DARES.length)] : String(ctx.argsText || '').trim()
    const spin = SPINS[Math.floor(Math.random() * SPINS.length)]

    const mentionText = mention ? mentionTag(jid) : name
    const lines = [
      '🎰 *RULETA*',
      '',
      `${spin} ${mentionText}`,
    ]
    if (dare) lines.push('', `Reto: ${dare}`)

    await ctx.send({ text: lines.join('\n'), mentions: mention ? [mention] : undefined })
  },
}
