import { findParticipant, groupMetadata, senderJid } from '../utils/roles.js'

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

function shuffle(arr) {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function percent() {
  return Math.floor(Math.random() * 101)
}

const COMMENTS = [
  [95, 'ya cásense, qué esperan 💍'],
  [80, 'hay química, nomás no se hacen weyes 😏'],
  [65, 'se traen ganas, pero les da pena'],
  [45, 'ni tan mal, pero tampoco se emocionen'],
  [25, 'puro cotorreo, no hay futuro 😅'],
  [0, 'nel, eso ni juntando los universos'],
]

function comment(p) {
  return (COMMENTS.find(([min]) => p >= min) || COMMENTS[COMMENTS.length - 1])[1]
}

function bar(p) {
  const filled = Math.round(p / 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}

function shipLabel(aName, bName) {
  const a = String(aName || '').replace(/@/g, '').trim()
  const b = String(bName || '').replace(/@/g, '').trim()
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return 'amor random'
  const left = a.slice(0, Math.ceil(Math.max(2, a.length / 2)))
  const right = b.slice(Math.floor(b.length / 2))
  return (left + right).replace(/\s+/g, '') || 'amor random'
}

function resolvePerson(meta, rawJid, fallbackName = '') {
  const participant = meta ? findParticipant(meta, rawJid) : null
  const jid = participant?.phoneNumber || participant?.id || rawJid || ''
  const name = String(fallbackName || '').trim() || pickName(participant, jid)
  return { jid, name }
}

export default {
  name: 'ship',
  usage: '.ship @persona1 @persona2 | .ship nombre1 y nombre2',
  description: 'Calcula compatibilidad entre dos personas del grupo (puro cotorreo).',

  async run(ctx) {
    const mentioned = Array.isArray(ctx.message?.message?.extendedTextMessage?.contextInfo?.mentionedJid)
      ? ctx.message.message.extendedTextMessage.contextInfo.mentionedJid
      : []
    const meta = ctx.jid.endsWith('@g.us') ? await groupMetadata(ctx.sock, ctx.jid) : null

    let a = { jid: '', name: '' }
    let b = { jid: '', name: '' }

    if (mentioned.length >= 2) {
      a = resolvePerson(meta, mentioned[0])
      b = resolvePerson(meta, mentioned[1])
    } else {
      const raw = String(ctx.argsText || '').trim()
      const parts = raw.split(/\s+(?:y|con|x|vs)\s+|[|,]/i).map((s) => s.trim()).filter(Boolean)

      if (mentioned.length === 1) {
        a = resolvePerson(meta, senderJid(ctx.message), String(ctx.message?.pushName || '').trim())
        b = resolvePerson(meta, mentioned[0])
      } else if (parts.length >= 2) {
        a = { jid: '', name: parts[0] }
        b = { jid: '', name: parts.slice(1).join(' ') }
      } else if (meta?.participants?.length) {
        const sender = normJid(senderJid(ctx.message))
        const pool = shuffle(meta.participants.filter((p) => p?.id && normJid(p.id) !== sender))
        if (pool.length >= 2) {
          a = { jid: senderJid(ctx.message), name: String(ctx.message?.pushName || '').trim() || 'Tú' }
          b = resolvePerson(meta, pool[0]?.phoneNumber || pool[0]?.id || '')
        } else {
          await ctx.reply('Menciona a dos personas: .ship @uno @dos')
          return
        }
      } else {
        await ctx.reply('Uso: .ship @persona1 @persona2 (o .ship nombre1 y nombre2)')
        return
      }
    }

    const p = percent()
    const label = shipLabel(a.name, b.name)
    const mentions = [a.jid, b.jid].map(toMentionJid).filter(Boolean)
    const aDisplay = toMentionJid(a.jid) ? mentionTag(a.jid) : a.name
    const bDisplay = toMentionJid(b.jid) ? mentionTag(b.jid) : b.name

    const text = [
      '💘 *SHIP DEL MOMENTO*',
      '',
      `${aDisplay} + ${bDisplay}`,
      `❤️ ${bar(p)} ${p}%`,
      `Nombre del ship: *${label}*`,
      '',
      comment(p),
    ].join('\n')

    await ctx.send({ text, mentions: mentions.length ? mentions : undefined })
  },
}
