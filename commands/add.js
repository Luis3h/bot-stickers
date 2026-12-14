import {
  botJids,
  findParticipant,
  groupMetadata,
  invalidateGroup,
  isBotAdmin,
  memberInfo,
  participantName,
  sameJid,
} from '../utils/roles.js'
import {
  cleanTarget,
  findByText,
  mentionedJids,
  quotedParticipant,
  setPendingAction,
} from './kick.js'

function ok(targetJid, name) {
  return { ok: true, targetJid, name }
}

function fail(error) {
  return { ok: false, error }
}

function toPhoneJid(raw) {
  let value = String(raw || '').trim()
  if (!value) return ''

  value = value.replace(/^@+/, '')

  if (value.includes('@')) {
    const [user, server = ''] = value.split('@')
    const phoneUser = user.split(':')[0].replace(/\D/g, '')
    if (!phoneUser) return ''

    if (server === 's.whatsapp.net') return `${phoneUser}@s.whatsapp.net`
    if (server === 'c.us') return `${phoneUser}@s.whatsapp.net`
    return ''
  }

  const digits = value.replace(/\D/g, '')
  return digits.length >= 6 ? `${digits}@s.whatsapp.net` : ''
}

async function phoneJidFromJid(sock, jid) {
  const value = String(jid || '').trim()
  const simple = toPhoneJid(value)
  if (simple) return simple

  const server = value.includes('@') ? value.split('@')[1] : ''
  if (server !== 'lid' && server !== 'hosted.lid') return ''

  const getPNForLID = sock?.signalRepository?.lidMapping?.getPNForLID
  if (typeof getPNForLID !== 'function') return ''

  try {
    const phoneNumber = await getPNForLID.call(sock.signalRepository.lidMapping, value)
    return phoneNumber ? toPhoneJid(phoneNumber) : ''
  } catch {
    return ''
  }
}

function displayName(raw, targetJid) {
  const cleaned = cleanTarget(raw)
  return cleaned || String(targetJid || '').split('@')[0] || 'persona'
}

function findMember(metadata, jid) {
  return jid ? findParticipant(metadata, jid) : null
}

function alreadyMember(metadata, jid, name = 'Esa persona') {
  const participant = findMember(metadata, jid)
  if (!participant) return ''
  return `${participantName(participant) || name} ya está en el grupo.`
}

async function resolveAddTarget(sock, message, rawTarget, metadata) {
  const bots = botJids(sock)
  const isBot = (jid) => bots.some((bot) => sameJid(bot, jid))

  const mentioned = (mentionedJids(message) || []).filter(Boolean).map((jid) => String(jid))
  const nonBotMentions = mentioned.filter((jid) => !isBot(jid))

  for (const jid of nonBotMentions) {
    const existing = findParticipant(metadata, jid)
    if (existing) return fail(`${participantName(existing) || 'Esa persona'} ya está en el grupo.`)

    const targetJid = await phoneJidFromJid(sock, jid)
    if (targetJid) {
      const duplicate = alreadyMember(metadata, targetJid)
      if (duplicate) return fail(duplicate)
      if (isBot(targetJid)) return fail('No puedo agregarme a mí mismo.')

      return ok(targetJid, displayName(jid.split('@')[0], targetJid))
    }
  }

  const quoted = quotedParticipant(message)
  if (quoted && !isBot(quoted)) {
    const existing = findParticipant(metadata, quoted)
    if (existing) return fail(`${participantName(existing) || 'Esa persona'} ya está en el grupo.`)

    const targetJid = await phoneJidFromJid(sock, quoted)
    if (targetJid) {
      const duplicate = alreadyMember(metadata, targetJid)
      if (duplicate) return fail(duplicate)
      if (isBot(targetJid)) return fail('No puedo agregarme a mí mismo.')
      return ok(targetJid, displayName('', targetJid))
    }
  }

  const cleaned = cleanTarget(rawTarget)
  if (!cleaned) {
    if (nonBotMentions.length || quoted) {
      return fail(
        'No pude obtener el número. Menciónalo si ya está en el grupo, o pásame su número con código de país.',
      )
    }

    return fail('No sé quién es. Menciónalo con @ o pásame su número con código de país.')
  }

  const phoneCandidate = await phoneJidFromJid(sock, cleaned)
  if (phoneCandidate) {
    const duplicate = alreadyMember(metadata, phoneCandidate)
    if (duplicate) return fail(duplicate)
    if (isBot(phoneCandidate)) return fail('No puedo agregarme a mí mismo.')
    return ok(phoneCandidate, displayName(cleaned, phoneCandidate))
  }

  const byJid = findMember(metadata, cleaned)
  if (byJid) return fail(`${participantName(byJid) || 'Esa persona'} ya está en el grupo.`)

  const found = findByText(metadata, cleaned)
  const unique = []
  for (const participant of found) {
    if (!unique.some((item) => sameJid(item.id, participant.id))) unique.push(participant)
  }

  if (unique.length === 1) return fail(`${participantName(unique[0]) || 'Esa persona'} ya está en el grupo.`)
  if (unique.length > 1) {
    const names = unique.slice(0, 5).map(participantName).join(', ')
    return fail(`Esa persona ya está en el grupo; hay varias coincidencias: ${names}.`)
  }

  if (nonBotMentions.length || quoted) {
    return fail(
      'No pude obtener el número. Si la persona no está en el grupo, pásame su número con código de país.',
    )
  }

  return fail(
    `No pude resolver "${cleaned}". Menciónalo con @ si está en el grupo, o pásame su número con código de país.`,
  )
}

function resultStatus(results) {
  return String(results?.[0]?.status ?? '')
}

async function verifyAdded(sock, jid, targetJid) {
  invalidateGroup(jid)
  const metadata = await groupMetadata(sock, jid)
  return Boolean(findParticipant(metadata, targetJid))
}

// Se vuelve a validar permisos, bot admin y objetivo justo antes de agregar.
export async function executePendingAdd(sock, message, action, reply) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  const targetJid = action.targetJid || action.participant?.id || action.participant?.phoneNumber
  const name = action.name || String(targetJid || '').split('@')[0] || 'persona'
  if (!targetJid) {
    await reply(`Ya no encuentro a ${name}.`)
    return
  }

  invalidateGroup(jid)
  const info = await memberInfo(sock, message)

  if (!info.isGroup) {
    await reply('Solo puedo agregar gente a un grupo.')
    return
  }

  if (!info.isAdmin || message?.key?.fromMe || botJids(sock).some((bot) => sameJid(bot, info.sender))) {
    await reply('Solo un admin del grupo puede agregar gente.')
    return
  }

  const existing = findParticipant(info.metadata, targetJid)
  if (existing) {
    await reply(`${participantName(existing) || name} ya está en el grupo.`)
    return
  }

  if (botJids(sock).some((bot) => sameJid(bot, targetJid))) {
    await reply('No puedo agregarme a mí mismo.')
    return
  }

  if (!(await isBotAdmin(sock, jid))) {
    await reply('Necesito ser admin del grupo para agregar gente. Hazme admin y me lo pides de nuevo.')
    return
  }

  try {
    const results = await sock.groupParticipantsUpdate(jid, [targetJid], 'add')
    invalidateGroup(jid)

    const status = resultStatus(results)
    if (status === '200') {
      console.log(`[MOD] ${info.sender} agrego a ${name} en ${jid}`)
      await reply(`✅ ${name} fue agregado.`)
      return
    }

    if (!status) {
      // Some Baileys versions return an empty list; verify against fresh metadata.
      if (await verifyAdded(sock, jid, targetJid)) {
        console.log(`[MOD] ${info.sender} agrego a ${name} en ${jid}`)
        await reply(`✅ ${name} fue agregado.`)
        return
      }

      await reply(`No pude confirmar que ${name} haya entrado al grupo.`)
      return
    }

    if (status === '403') {
      await reply(
        'WhatsApp no me dejó agregarlo. Revisa que yo siga siendo admin, que la privacidad permita entrar y que el grupo no lo bloquee.',
      )
      return
    }

    if (status === '404' || status === '406') {
      await reply('No pude encontrar ese número en WhatsApp.')
      return
    }

    if (status === '409') {
      await reply(`${name} ya está en el grupo.`)
      return
    }

    await reply(`No pude agregar a ${name}${status ? ` (código ${status})` : ''}.`)
  } catch (error) {
    invalidateGroup(jid)
    console.log(`[ERROR] No pude agregar a ${name}: ${error.message}`)
    await reply(`No pude agregar a ${name}. Revisa que yo siga siendo admin del grupo.`)
  }
}

export default {
  name: 'add',
  usage: '@pixelbot agrega a +00 000 000 0000 o @persona',
  description:
    'Agrega una persona al grupo. Solo si quien lo pide es admin del grupo y el bot es admin. ' +
    'Args: numero con codigo de pais, JID telefono, @mencion si ya esta en el grupo, o nombre si coincide con un miembro. ' +
    'Si @xpersona no esta en el grupo, hace falta el numero. Pide confirmacion: cuando respondan si, no hace falta repetir el numero.',

  async run(ctx) {
    const info = await memberInfo(ctx.sock, ctx.message)

    if (!info.isGroup) {
      await ctx.reply('Solo puedo agregar gente a un grupo.')
      return
    }

    if (!info.isAdmin || ctx.message?.key?.fromMe || botJids(ctx.sock).some((bot) => sameJid(bot, info.sender))) {
      await ctx.reply('Solo un admin del grupo puede agregar gente.')
      return
    }

    if (!(await isBotAdmin(ctx.sock, info.jid))) {
      await ctx.reply('Necesito ser admin del grupo para agregar gente. Hazme admin y me lo pides de nuevo.')
      return
    }

    const metadata = info.metadata || { participants: [] }
    const resolved = await resolveAddTarget(ctx.sock, ctx.message, ctx.argsText, metadata)
    if (!resolved.ok) {
      await ctx.reply(resolved.error)
      return
    }

    const seconds = setPendingAction(info, {
      type: 'add',
      targetJid: resolved.targetJid,
      name: resolved.name,
    })

    await ctx.reply(
      `⚠️ Voy a agregar a *${resolved.name}* al grupo.\n` +
        `Confirma con *sí* (o *@pixelbot sí*) o cancela con *no*.\n` +
        `_(vence en ${seconds} segundos)_`,
    )
  },
}
