// Prefetch de .yt: una sola cancion a la vez y con vencimiento.
// El audio se entrega al confirmar solo si el usuario responde antes del TTL;
// si no confirma, la entrada se descarta y la cache borra el archivo.

export const PREFETCH_TTL_MS = 5 * 60 * 1000

export function createPrefetchQueue({ now = Date.now, armTimer } = {}) {
  let active = false
  const entries = new Map()

  function scheduleCleanup(key, entry) {
    if (typeof armTimer !== 'function') return

    const ms = Math.max(0, entry.expiresAt - now())
    armTimer(() => {
      if (entries.get(key) === entry) entries.delete(key)
    }, ms)
  }

  return {
    get active() {
      return active
    },

    // Arranca una tarea si no hay otra corriendo. Devuelve la entrada
    // ({ promise, expiresAt }) o null si ya hay un prefetch en curso.
    start(key, task, { ttlMs = PREFETCH_TTL_MS } = {}) {
      if (!key || active) return null

      active = true
      const entry = { expiresAt: now() + ttlMs, promise: null }

      entry.promise = Promise.resolve()
        .then(task)
        .finally(() => {
          active = false
        })

      entries.set(key, entry)
      scheduleCleanup(key, entry)
      return entry
    },

    // Entrega la entrada una sola vez y solo si sigue vigente.
    take(key) {
      const entry = entries.get(key)
      if (!entry) return null

      entries.delete(key)
      return entry.expiresAt > now() ? entry : null
    },

    size() {
      return entries.size
    },
  }
}
