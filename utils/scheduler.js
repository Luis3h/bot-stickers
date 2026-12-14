import config from '../config.js'
import { sendTracked } from './outgoing.js'
import { closePoll, openPolls, pollResults } from './polls.js'

let timer = null
let running = false

async function processPolls(sock) {
  if (config.polls?.enabled === false) return

  const now = Date.now()
  for (const poll of openPolls()) {
    if (poll.closesAt > now) continue

    try {
      const closed = closePoll(poll.id)
      if (!closed.ok) continue

      const results = pollResults(poll.id)
      if (results?.text) await sendTracked(sock, poll.chat, { text: results.text })
    } catch (error) {
      console.log(`[WARN] No pude cerrar la encuesta #${poll.id}: ${error.message}`)
    }
  }
}

async function tick(getSock) {
  if (running) return

  const sock = typeof getSock === 'function' ? getSock() : null
  if (!sock) return

  running = true
  try {
    await processPolls(sock)
  } catch (error) {
    console.log(`[WARN] Fallo el tick del programador: ${error.message}`)
  } finally {
    running = false
  }
}

export function startScheduler(getSock) {
  if (timer) return timer

  const tickMs = Math.max(1000, Number(config.polls?.tickMs) || 15000)
  timer = setInterval(() => {
    void tick(getSock).catch((error) => {
      console.log(`[WARN] Fallo el programador: ${error.message}`)
    })
  }, tickMs)
  timer.unref?.()
  return timer
}

export function stopScheduler() {
  if (!timer) return
  clearInterval(timer)
  timer = null
}
