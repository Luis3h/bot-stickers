import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import { decryptPollVote, proto } from '@whiskeysockets/baileys'
import config from '../config.js'

// No tocar data/ real: SQLite temporal durante estas pruebas.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelbot-polls-test-'))
config.paths.db = path.join(tmpDir, 'test.sqlite')

const dbApi = await import('../utils/db.js')
dbApi.initDb(config.paths.db)
const polls = await import('../utils/polls.js')
const reactions = await import('../utils/poll-reactions.js')
const store = await import('../utils/message-store.js')
const pollCommand = (await import('../commands/poll.js')).default

after(() => {
  try {
    dbApi.closeDb()
  } catch {}
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

function sha256(text) {
  return createHash('sha256').update(text).digest()
}

// Inverso de decryptPollVote (misma derivación HMAC + AES-256-GCM).
function encryptVote(selectedOptions, { secret, creator, voter, messageId }) {
  const payload = proto.Message.PollVoteMessage.encode(
    proto.Message.PollVoteMessage.create({ selectedOptions }),
  ).finish()

  const sign = Buffer.concat([
    Buffer.from(messageId),
    Buffer.from(creator),
    Buffer.from(voter),
    Buffer.from('Poll Vote'),
    Buffer.from([1]),
  ])
  // Baileys: hmacSign(buffer, key) => HMAC con `key` sobre `buffer`.
  const key0 = createHmac('sha256', Buffer.alloc(32)).update(secret).digest()
  const decKey = createHmac('sha256', key0).update(sign).digest()
  const iv = randomBytes(12)
  const aad = Buffer.from(`${messageId}\u0000${voter}`)

  const cipher = createCipheriv('aes-256-gcm', decKey, iv)
  cipher.setAAD(aad)
  const encPayload = Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()])

  return { encPayload, encIv: iv }
}

test('message store: getMessage recupera el sentMsg y su messageSecret', () => {
  const secret = randomBytes(32)
  const sent = {
    key: { id: 'POLL-STORE-1' },
    message: {
      deviceSentMessage: {
        message: {
          pollCreationMessageV3: { name: 'Pregunta' },
          messageContextInfo: { messageSecret: secret },
        },
      },
    },
  }

  store.rememberMessage(sent)

  assert.equal(store.getStoredMessage({ id: 'POLL-STORE-1' }), sent)
  assert.deepEqual(Buffer.from(store.extractMessageSecret(sent.message)), secret)
})

test('poll: guarda el mensaje enviado y usa el messageSecret real', async () => {
  const sentSecret = randomBytes(32)
  let sentContent = null

  const ctx = {
    jid: '123@g.us',
    message: { key: { remoteJid: '123@g.us', participant: '456@s.whatsapp.net' } },
    argsText: '¿Vamos? | Sí | No',
    reply: async (text) => {
      throw new Error(`respuesta inesperada: ${text}`)
    },
    send: async (content) => {
      sentContent = content
      return {
        key: { id: 'POLL-CMD-1' },
        message: {
          pollCreationMessageV3: { name: content.poll.name },
          messageContextInfo: { messageSecret: sentSecret },
        },
      }
    },
  }

  await pollCommand.run(ctx)

  assert.ok(sentContent?.poll)
  assert.equal(polls.findPollByMessageId('POLL-CMD-1')?.question, '¿Vamos?')
  assert.deepEqual(polls.getPollSecret('POLL-CMD-1'), sentSecret)
  assert.equal(store.getStoredMessage('POLL-CMD-1')?.key?.id, 'POLL-CMD-1')
})

test('voto: descifra aunque el cliente use LID para creador y votante', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-VOTE-LID-1'
  const created = polls.createPoll({
    chat: 'grupo@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Sí o no?',
    options: ['Sí', 'No'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)

  store.rememberMessage({
    key: { id: messageId },
    message: {
      pollCreationMessageV3: { name: '¿Sí o no?' },
      messageContextInfo: { messageSecret: secret },
    },
  })

  const botPn = '111@s.whatsapp.net'
  const botLid = '999@lid'
  const voterPn = '222@s.whatsapp.net'
  const voterLid = '888@lid'

  // El votante llega como LID, pero su nombre real vive en member_stats.
  dbApi
    .getDb()
    .prepare(
      'INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen) VALUES (?, ?, 1, 0, 0, ?, ?)',
    )
    .run('grupo@g.us', voterLid, 'Alex Angel Gonzalez', new Date().toISOString())

  const vote = encryptVote([sha256('Sí')], {
    secret,
    creator: botLid,
    voter: voterLid,
    messageId,
  })

  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: botLid },
    signalRepository: {
      lidMapping: {
        getPNForLID: async (lid) => (lid === botLid ? botPn : lid === voterLid ? voterPn : null),
        getLIDForPN: async (pn) => (pn === botPn ? botLid : pn === voterPn ? voterLid : null),
      },
    },
  }

  const handled = await reactions.handlePollUpdateMessage(sock, {
    key: { remoteJid: 'grupo@g.us', participant: voterLid, participantAlt: voterPn, fromMe: false },
    message: {
      pollUpdateMessage: {
        pollCreationMessageKey: {
          remoteJid: 'grupo@g.us',
          participant: botLid,
          fromMe: true,
          id: messageId,
        },
        vote,
        senderTimestampMs: Date.now(),
      },
    },
  })

  assert.equal(handled, true)
  const results = polls.pollResults(created.id)
  assert.equal(results.counts[0], 1)
  assert.equal(results.counts[1], 0)
  // Se guardó con el PN canónico, pero el nombre se resolvió por el LID.
  assert.equal(polls.pollVoteBreakdown(created.id)[0].voters[0].name, 'Alex Angel Gonzalez')
})

test('voto: usa el secreto persistido en SQLite si el store ya no tiene el mensaje', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-VOTE-KV-1'
  const created = polls.createPoll({
    chat: 'otro@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿A o B?',
    options: ['A', 'B'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  const creator = '111@s.whatsapp.net'
  const voter = '333@s.whatsapp.net'
  const vote = encryptVote([sha256('B')], { secret, creator, voter, messageId })

  const sock = { user: { id: '111:2@s.whatsapp.net' } }
  const handled = await reactions.handlePollUpdateMessage(sock, {
    key: { remoteJid: 'otro@g.us', participant: voter, fromMe: false },
    message: {
      pollUpdateMessage: {
        pollCreationMessageKey: { remoteJid: 'otro@g.us', fromMe: true, id: messageId },
        vote,
        senderTimestampMs: Date.now(),
      },
    },
  })

  assert.equal(handled, true)
  const results = polls.pollResults(created.id)
  assert.equal(results.counts[0], 0)
  assert.equal(results.counts[1], 1)
})

test('voto: selectedOptions vacío elimina el voto previo del usuario', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-VOTE-UNVOTE-1'
  const created = polls.createPoll({
    chat: 'desmarca@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Cuál es mejor?',
    options: ['A', 'B'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  const creator = '111@s.whatsapp.net'
  const voter = '333@s.whatsapp.net'
  const sock = { user: { id: '111:2@s.whatsapp.net' } }
  const pollUpdate = (vote) => ({
    key: { remoteJid: 'desmarca@g.us', participant: voter, fromMe: false },
    message: {
      pollUpdateMessage: {
        pollCreationMessageKey: { remoteJid: 'desmarca@g.us', fromMe: true, id: messageId },
        vote,
        senderTimestampMs: Date.now(),
      },
    },
  })

  await reactions.handlePollUpdateMessage(
    sock,
    pollUpdate(encryptVote([sha256('A')], { secret, creator, voter, messageId })),
  )
  assert.equal(polls.pollResults(created.id).counts[0], 1)

  // Desmarca el voto: WhatsApp manda la lista de opciones vacía.
  await reactions.handlePollUpdateMessage(
    sock,
    pollUpdate(encryptVote([], { secret, creator, voter, messageId })),
  )

  const results = polls.pollResults(created.id)
  assert.equal(results.total, 0)
  const row = dbApi
    .getDb()
    .prepare('SELECT COUNT(*) AS n FROM poll_votes WHERE poll_id = ? AND voter = ?')
    .get(created.id, voter)
  assert.equal(row.n, 0)
})

test('votos: el desglose guarda nombres por opción y actualiza el nombre', () => {
  const created = polls.createPoll({
    chat: 'nombres@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Quién va?',
    options: ['Sí', 'No'],
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)

  polls.castVote(created.id, '222@s.whatsapp.net', 0, 'Ana')
  polls.castVote(created.id, '333@s.whatsapp.net', 0, 'Alex')
  polls.castVote(created.id, '444@s.whatsapp.net', 1, 'Eva')
  polls.castVote(created.id, '222@s.whatsapp.net', 1, 'Ana María')

  const rows = polls.pollVoteBreakdown(created.id)
  assert.equal(rows[0].count, 1)
  assert.deepEqual(rows[0].voters.map((voter) => voter.name), ['Alex'])
  assert.equal(rows[1].count, 2)
  assert.deepEqual(rows[1].voters.map((voter) => voter.name).sort(), ['Ana María', 'Eva'])

  const snapshot = polls.pollSnapshot(polls.getPoll(created.id))
  assert.equal(snapshot.totalVotes, 3)
})

test('votos: el desglose resuelve nombres de member_stats por @lid y su equivalente PN', () => {
  const chat = 'nombres-lid@g.us'
  const created = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: '¿Quién vota?',
    options: ['Sí', 'No'],
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)

  const now = new Date().toISOString()
  const insert = dbApi
    .getDb()
    .prepare(
      'INSERT INTO member_stats (chat, jid, messages, commands, stickers, nickname, last_seen) VALUES (?, ?, 1, 0, 0, ?, ?)',
    )
  insert.run(chat, '900000000000004@lid', 'Alex Angel Gonzalez', now)
  insert.run(chat, '777@lid', 'Votante PN', now)

  polls.castVote(created.id, '900000000000004@lid', 0, '')
  polls.castVote(created.id, '777@s.whatsapp.net', 1, '')

  const rows = polls.pollVoteBreakdown(created.id)
  assert.equal(rows[0].voters[0].name, 'Alex Angel Gonzalez')
  // El voto se guardó como PN, pero member_stats lo tiene como LID.
  assert.equal(rows[1].voters[0].name, 'Votante PN')
})

test('votos: un voto fromMe se muestra como PixelBot', () => {
  const messageId = 'POLL-BOT-NAME-1'
  const created = polls.createPoll({
    chat: 'bot-nombre@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Voto del bot?',
    options: ['Sí', 'No'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)

  reactions.handlePollUpdateEvent([
    {
      key: { id: messageId },
      update: {
        pollUpdates: [
          {
            pollUpdateMessageKey: { remoteJid: 'bot-nombre@g.us', fromMe: true, id: 'VOTE-BOT-1' },
            vote: { selectedOptions: [sha256('Sí')] },
          },
        ],
      },
    },
  ])

  const rows = polls.pollVoteBreakdown(created.id)
  assert.equal(rows[0].voters[0].name, 'PixelBot')
})

test('bot vote: construye un pollUpdateMessage que Baileys puede descifrar', () => {
  const secret = randomBytes(32)
  const poll = {
    id: 77,
    chat: 'grupo@g.us',
    messageId: 'POLL-BOT-BUILD-1',
    options: ['Sí', 'No'],
  }

  const update = reactions.buildPollVoteMessage({
    poll,
    optionIndex: 1,
    secret,
    creatorJid: '999@lid',
    voterJid: '999@lid',
  })

  assert.equal(update.pollCreationMessageKey.id, 'POLL-BOT-BUILD-1')
  assert.equal(update.pollCreationMessageKey.remoteJid, 'grupo@g.us')
  assert.equal(update.pollCreationMessageKey.fromMe, true)
  // La encuesta original no tenía participant: el voto tampoco debe agregarlo.
  assert.equal(update.pollCreationMessageKey.participant, undefined)
  assert.equal(update.vote.encIv.length, 12)
  assert.equal(typeof update.senderTimestampMs, 'number')

  const decoded = decryptPollVote(update.vote, {
    pollEncKey: secret,
    pollCreatorJid: '999@lid',
    pollMsgId: 'POLL-BOT-BUILD-1',
    voterJid: '999@lid',
  })
  assert.deepEqual(Buffer.from(decoded.selectedOptions[0]), sha256('No'))

  // Si la key original sí trae participant, se conserva tal cual.
  const withParticipant = reactions.buildPollVoteMessage({
    poll,
    optionIndex: 0,
    secret,
    creatorJid: '999@lid',
    voterJid: '999@lid',
    creationKey: {
      remoteJid: 'grupo@g.us',
      fromMe: true,
      id: 'POLL-BOT-BUILD-1',
      participant: '999@lid',
    },
  })
  assert.equal(withParticipant.pollCreationMessageKey.participant, '999@lid')
})

test('bot vote: voteAsBot envía por relayMessage y registra el voto en el panel', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-BOT-SEND-1'
  const created = polls.createPoll({
    chat: 'grupo@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Votamos?',
    options: ['Sí', 'No'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  let relayed = null
  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: '999@lid', name: 'PixelBot' },
    groupMetadata: async () => ({ addressingMode: 'lid' }),
    relayMessage: async (jid, message, options) => {
      relayed = { jid, message, options }
    },
  }

  const result = await reactions.voteAsBot(sock, { pollId: created.id, optionIndex: 0 })
  assert.equal(result.ok, true)
  assert.equal(relayed.jid, 'grupo@g.us')
  assert.equal(relayed.message.pollUpdateMessage.pollCreationMessageKey.id, messageId)
  assert.equal(relayed.message.pollUpdateMessage.pollCreationMessageKey.participant, undefined)
  assert.equal(relayed.message.pollUpdateMessage.vote.encIv.length, 12)
  assert.ok(relayed.options.messageId)
  assert.equal(relayed.options.additionalNodes[0].attrs.polltype, 'vote')
  assert.equal(relayed.options.additionalNodes[0].attrs.content_type, 'add_on')

  // En grupos LID el creador viaja como LID y el votante como PN.
  const decoded = decryptPollVote(relayed.message.pollUpdateMessage.vote, {
    pollEncKey: secret,
    pollCreatorJid: '999@lid',
    pollMsgId: messageId,
    voterJid: '111@s.whatsapp.net',
  })
  assert.deepEqual(Buffer.from(decoded.selectedOptions[0]), sha256('Sí'))

  const rows = polls.pollVoteBreakdown(created.id)
  assert.equal(rows[0].count, 1)
  assert.equal(rows[0].voters[0].name, 'PixelBot')

  const invalid = await reactions.voteAsBot(sock, { pollId: created.id, optionIndex: 99 })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.status, 400)
})

test('encuesta reciente: toma la ultima abierta del chat y respeta el id', () => {
  const chat = 'reciente@g.us'
  const first = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: 'Primera',
    options: ['A', 'B'],
    closesAt: Date.now() + 60_000,
  })
  const second = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: 'Segunda',
    options: ['C', 'D'],
    closesAt: Date.now() + 60_000,
  })
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)

  assert.equal(polls.recentPollForChat(chat)?.id, second.id)
  assert.equal(polls.recentPollForChat(chat, { pollId: first.id })?.question, 'Primera')
  assert.equal(polls.recentPollForChat('otro-chat@g.us'), null)

  polls.closePoll(second.id)
  assert.equal(polls.recentPollForChat(chat)?.id, first.id)
  polls.closePoll(first.id)
  assert.equal(polls.recentPollForChat(chat), null)
})

test('matchPollOption acepta texto sin tildes, numero, emoji y parciales', () => {
  const poll = { options: ['Sí, vamos', 'No, después', 'Tal vez'] }

  assert.equal(polls.matchPollOption(poll, 'si, vamos').index, 0)
  assert.equal(polls.matchPollOption(poll, 'no, despues').index, 1)
  assert.equal(polls.matchPollOption(poll, '2').index, 1)
  assert.equal(polls.matchPollOption(poll, '2️⃣').index, 1)
  assert.equal(polls.matchPollOption(poll, 'tal vez').index, 2)
  assert.equal(polls.matchPollOption(poll, 'vamos').index, 0)

  const ambiguous = polls.matchPollOption({ options: ['Gato negro', 'Gato blanco'] }, 'gato')
  assert.equal(ambiguous.ok, false)
  assert.match(ambiguous.error, /ambigua/i)

  assert.equal(polls.matchPollOption(poll, '9').ok, false)
  assert.equal(polls.matchPollOption(poll, '').ok, false)
})

test('votar_encuesta: vota en la encuesta reciente y registra el voto del bot', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-VOTE-RECENT-1'
  const chat = 'votar-reciente@g.us'
  const created = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: '¿Cuál prefieres?',
    options: ['Uno', 'Dos'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  const relayed = []
  const sent = []
  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: '999@lid' },
    groupMetadata: async () => ({ addressingMode: 'lid' }),
    relayMessage: async (jid, message, options) => {
      relayed.push({ jid, message, options })
    },
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: `react-${sent.length}` } }
    },
  }

  const result = await reactions.voteInRecentPoll(sock, { chat, option: 'dos' })
  assert.equal(result.ok, true)
  assert.equal(result.option, 'Dos')
  assert.equal(result.optionIndex, 1)
  assert.equal(result.question, '¿Cuál prefieres?')
  assert.equal(result.native, true)
  assert.equal(result.reaction, true)
  assert.equal(result.emoji, '2️⃣')
  assert.equal(relayed.length, 1)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].content.react.text, '2️⃣')
  assert.equal(sent[0].content.react.key.id, messageId)

  const rows = polls.pollVoteBreakdown(created.id)
  assert.equal(rows[1].count, 1)
  assert.equal(rows[1].voters[0].name, 'PixelBot')

  const missingOption = await reactions.voteInRecentPoll(sock, { chat, option: 'tres' })
  assert.equal(missingOption.ok, false)

  const missingPoll = await reactions.voteInRecentPoll(sock, { chat: 'sin-encuesta@g.us', option: 'uno' })
  assert.equal(missingPoll.ok, false)
  assert.match(missingPoll.error, /No hay encuestas abiertas/i)
})

test('votar_encuesta: si citan una encuesta, vota en esa y no en la mas reciente', async () => {
  const secret = randomBytes(32)
  const quotedId = 'POLL-QUOTED-1'
  const chat = 'votar-citada@g.us'
  const quoted = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: '¿La citada?',
    options: ['Sí', 'No'],
    messageId: quotedId,
    closesAt: Date.now() + 60_000,
  })
  const newest = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: '¿La nueva?',
    options: ['A', 'B'],
    closesAt: Date.now() + 60_000,
  })
  assert.equal(quoted.ok, true)
  assert.equal(newest.ok, true)
  polls.setPollSecret(quotedId, secret)

  const reacted = []
  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: '999@lid' },
    groupMetadata: async () => ({ addressingMode: 'lid' }),
    relayMessage: async () => {},
    sendMessage: async (jid, content) => {
      reacted.push({ jid, content })
      return { key: { id: `react-${reacted.length}` } }
    },
  }

  const result = await reactions.voteInRecentPoll(sock, {
    chat,
    option: 'Sí',
    messageId: quotedId,
  })

  assert.equal(result.ok, true)
  assert.equal(result.pollId, quoted.id)
  assert.equal(result.question, '¿La citada?')
  assert.equal(result.reaction, true)
  assert.equal(result.emoji, '1️⃣')
  assert.equal(reacted[0].content.react.key.id, quotedId)
  assert.equal(polls.pollSnapshot(polls.getPoll(newest.id)).totalVotes, 0)

  // Encuesta citada que el bot no tiene registrada: no cae en la mas reciente.
  const unknown = await reactions.voteInRecentPoll(sock, {
    chat,
    option: 'A',
    messageId: 'ENCUESTA-AJENA',
  })
  assert.equal(unknown.ok, false)
  assert.match(unknown.error, /No tengo registrada/)
  assert.equal(polls.pollSnapshot(polls.getPoll(newest.id)).totalVotes, 0)
})

test('votar_encuesta: si el voto nativo falla, deja la reacción numérica', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-REACT-FALLBACK-1'
  const chat = 'votar-reaccion@g.us'
  const created = polls.createPoll({
    chat,
    creator: '111@s.whatsapp.net',
    question: '¿Reacción?',
    options: ['Sí', 'No'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  const sent = []
  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: '999@lid' },
    groupMetadata: async () => ({ addressingMode: 'lid' }),
    relayMessage: async () => {
      throw new Error('el servidor rechazó el voto')
    },
    sendMessage: async (jid, content) => {
      sent.push({ jid, content })
      return { key: { id: `react-${sent.length}` } }
    },
  }

  const result = await reactions.voteInRecentPoll(sock, { chat, option: '2' })
  assert.equal(result.ok, true)
  assert.equal(result.native, false)
  assert.equal(result.reaction, true)
  assert.equal(result.emoji, '2️⃣')
  assert.match(result.warning, /rechazó/)
  assert.equal(sent[0].content.react.text, '2️⃣')

  // Si tampoco se puede reaccionar, la herramienta sí reporta el fallo.
  sock.sendMessage = async () => {
    throw new Error('sin permiso para reaccionar')
  }
  const failed = await reactions.voteInRecentPoll(sock, { chat, option: '1' })
  assert.equal(failed.ok, false)
})

test('bot vote: si falla el primer JID reintenta con otra combinación', async () => {
  const secret = randomBytes(32)
  const messageId = 'POLL-BOT-FALLBACK-1'
  const created = polls.createPoll({
    chat: 'grupo@g.us',
    creator: '111@s.whatsapp.net',
    question: '¿Reintento?',
    options: ['Sí', 'No'],
    messageId,
    closesAt: Date.now() + 60_000,
  })
  assert.equal(created.ok, true)
  polls.setPollSecret(messageId, secret)

  const calls = []
  const sock = {
    user: { id: '111:2@s.whatsapp.net', lid: '999:4@lid' },
    groupMetadata: async () => ({ addressingMode: 'lid' }),
    relayMessage: async (jid, message, options) => {
      calls.push({ jid, message, options })
      if (calls.length === 1) throw new Error('sin sesión LID')
    },
  }

  const result = await reactions.voteAsBot(sock, { pollId: created.id, optionIndex: 1 })
  assert.equal(result.ok, true)
  assert.equal(calls.length, 2)
  // El primero fue creador LID + votante PN; al fallar se reintenta con LID+LID.
  assert.equal(result.voter, '999@lid')

  const decoded = decryptPollVote(calls[1].message.pollUpdateMessage.vote, {
    pollEncKey: secret,
    pollCreatorJid: '999@lid',
    pollMsgId: messageId,
    voterJid: '999@lid',
  })
  assert.deepEqual(Buffer.from(decoded.selectedOptions[0]), sha256('No'))
})
