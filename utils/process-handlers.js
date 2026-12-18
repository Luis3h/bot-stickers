// Guardas de proceso compartidas por el bot:
// - uncaughtException deja el proceso en estado indefinido: se sale con código
//   distinto de 0 para que el watchdog lo relance.
// - unhandledRejection solo se registra; el bot sigue vivo.
export function registerProcessHandlers({ shutdownFatal, log = console.log } = {}) {
  process.once('uncaughtException', (error) => {
    log('[ERROR] Error no controlado:', error)
    try {
      shutdownFatal?.(1)
    } finally {
      process.exit(1)
    }
  })

  process.on('unhandledRejection', (error) => {
    log('[ERROR] Promesa rechazada sin manejar:', error)
  })
}
