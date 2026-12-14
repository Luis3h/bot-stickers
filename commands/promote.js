import {
  botJids,
  findParticipant,
  groupMetadata,
  invalidateGroup,
  isBotAdmin,
  isParticipantAdmin,
  memberInfo,
  participantName,
  sameJid,
} from '../utils/roles.js'
import { resolveTarget, setPendingAction } from './kick.js'

function validatePromoteTarget(sock, info, participant) {
  const targetJid = participant?.id
  if (!targetJid) return 'No pude identificar a esa persona.'

  if (botJids(sock).some((bot) => sameJid(bot, targetJid))) return 'No puedo darme admin a mí mismo.'

  if (participant.admin === 'superadmin' || sameJid(info.metadata?.owner, targetJid)) {
    return `${participantName(participant)} es el creador del grupo; ya tiene admin.`
  }

  if (participant.admin === 'admin' || participant.admin === 'superadmin' || isParticipantAdmin(participant)) {
    return `${participantName(participant)} ya es admin del grupo.`
  }

  return ''
}

function resultStatus(results) {
  return String(results?.[0]?.status ?? '')
}

async function verifyPromoted(sock, jid, targetJid) {
  invalidateGroup(jid)
  const metadata = await groupMetadata(sock, jid)
  return isParticipantAdmin(findParticipant(metadata, targetJid))
}

// Vuelve a validar permisos, bot admin y objetivo justo antes de dar admin.
export async function executePendingPromote(sock, message, action, reply) {
  const jid = message?.key?.remoteJid
  if (!jid) return

  const targetJid = action.targetJid || action.participant?.id
  const name = action.name || String(targetJid || '').split('@')[0] || 'persona'
  if (!targetJid) {
    await reply(`Ya no encuentro a ${name}.`)
    return
  }

  invalidateGroup(jid)
  const info = await memberInfo(sock, message)

  if (!info.isGroup) {
    await reply('Solo puedo dar admin en un grupo.')
    return
  }

  if (!info.isAdmin || message?.key?.fromMe || botJids(sock).some((bot) => sameJid(bot, info.sender))) {
    await reply('Solo un admin del grupo puede dar admin.')
    return
  }

  const metadata = info.metadata || (await groupMetadata(sock, jid)) || { participants: [] }
  const target = findParticipant(metadata, targetJid)

  if (!target) {
    await reply(`${name} ya no está en el grupo.`)
    return
  }

  const problem = validatePromoteTarget(sock, { ...info, metadata }, target)
  if (problem) {
    await reply(problem)
    return
  }

  if (!(await isBotAdmin(sock, jid))) {
    await reply('Necesito ser admin del grupo para dar admin. Hazme admin y me lo pides de nuevo.')
    return
  }

  const targetId = target.id || targetJid

  try {
    const results = await sock.groupParticipantsUpdate(jid, [targetId], 'promote')
    invalidateGroup(jid)

    const status = resultStatus(results)
    const finalName = participantName(target) || name

    if (status === '200') {
      console.log(`[MOD] ${info.sender} dio admin a ${finalName} en ${jid}`)
      await reply(`✅ ${finalName} ahora es admin.`)
      return
    }

    if (!status) {
      if (await verifyPromoted(sock, jid, targetId)) {
        console.log(`[MOD] ${info.sender} dio admin a ${finalName} en ${jid}`)
        await reply(`✅ ${finalName} ahora es admin.`)
        return
      }

      await reply(`No pude confirmar que ${finalName} haya quedado como admin.`)
      return
    }

    if (status === '403') {
      await reply('WhatsApp no me dejó dar admin. Revisa que yo siga siendo admin del grupo.')
      return
    }

    if (status === '404' || status === '406') {
      await reply(`${finalName} ya no está en el grupo.`)
      return
    }

    await reply(`No pude dar admin a ${finalName} (código ${status || 'desconocido'}).`)
  } catch (error) {
    invalidateGroup(jid)
    console.log(`[ERROR] No pude dar admin a ${name}: ${error.message}`)
    await reply(`No pude dar admin a ${name}. Revisa que yo siga siendo admin del grupo.`)
  }
}

export default {
  name: 'promote',
  usage: '@pixelbot dale admin a @persona',
  description:
    'Da admin a un miembro del grupo. Solo si quien lo pide es admin del grupo y el bot es admin. ' +
    'Args: @mencion, mensaje citado, numero/JID, o nombre si coincide con un solo miembro. ' +
    'Si el usuario pide dar admin a alguien, llama esta herramienta con args. ' +
    'Pide confirmacion: cuando respondan si, ejecuta la accion.',

  async run(ctx) {
    const info = await memberInfo(ctx.sock, ctx.message)

    if (!info.isGroup) {
      await ctx.reply('Solo puedo dar admin en un grupo.')
      return
    }

    if (!info.isAdmin || ctx.message?.key?.fromMe || botJids(ctx.sock).some((bot) => sameJid(bot, info.sender))) {
      await ctx.reply('Solo un admin del grupo puede dar admin.')
      return
    }

    if (!(await isBotAdmin(ctx.sock, info.jid))) {
      await ctx.reply('Necesito ser admin del grupo para dar admin. Hazme admin y me lo pides de nuevo.')
      return
    }

    const resolved = resolveTarget(ctx.sock, info, ctx.message, ctx.argsText)
    if (!resolved.ok) {
      await ctx.reply(resolved.error.replace(/No sé a quién sacar/g, 'No sé a quién dar admin'))
      return
    }

    const problem = validatePromoteTarget(ctx.sock, info, resolved.participant)
    if (problem) {
      await ctx.reply(problem)
      return
    }

    const name = participantName(resolved.participant) || String(resolved.participant.id || '').split('@')[0] || 'persona'
    const seconds = setPendingAction(info, {
      type: 'promote',
      targetJid: resolved.participant.id,
      name,
    })

    await ctx.reply(
      `⚠️ Voy a dar admin a *${name}*.\n` +
        `Confirma con *sí* (o *@pixelbot sí*) o cancela con *no*.\n` +
        `_(vence en ${seconds} segundos)_`,
    )
  },
}
