import fs from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'

// Medicion temporal opcional para diagnosticar comandos pesados (.ss).
// Con PERF=1 imprime cada etapa y cada llamada a una herramienta externa con su
// duracion, el peso de salida y el numero de intento. Sin la variable todo es un
// no-op: las funciones solo ejecutan la tarea original, sin cambiar el resultado.
const enabled = process.env.PERF === '1'
const storage = new AsyncLocalStorage()

export function perfEnabled() {
  return enabled
}

function currentRun() {
  return storage.getStore() || null
}

function round(value) {
  return Math.round(value * 10) / 10
}

function formatValue(value) {
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

function formatMeta(meta = {}) {
  return Object.entries(meta)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => {
      const text = formatValue(value)
      return text === undefined ? null : `${key}=${text}`
    })
    .filter(Boolean)
    .join(' ')
}

function fileBytes(filePath) {
  try {
    return fs.statSync(filePath).size
  } catch {
    return null
  }
}

function dirBytes(dirPath) {
  try {
    let total = 0
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.isFile()) total += fileBytes(path.join(dirPath, entry.name)) || 0
    }
    return total
  } catch {
    return null
  }
}

function nextCount(run, key) {
  const value = (run.counters.get(key) || 0) + 1
  run.counters.set(key, value)
  return value
}

function emit(run, event) {
  run.events.push(event)

  const parts = [`[PERF] ${event.name}`]
  if (event.attempt != null) parts.push(`#${event.attempt}`)
  parts.push(`${round(event.ms)}ms`)
  if (event.outputBytes != null) parts.push(`out=${event.outputBytes}B`)

  const meta = formatMeta(event.meta)
  if (meta) parts.push(meta)

  console.log(parts.join(' '))
}

function printSummary(run) {
  const total = performance.now() - run.startedAt
  const stages = run.events.filter((event) => event.kind === 'stage')
  const tools = run.events.filter((event) => event.kind === 'tool')

  console.log(
    `[PERF] ==== ${run.label}: total ${round(total)}ms (${stages.length} etapas, ${tools.length} llamadas externas) ====`,
  )

  for (const stage of stages) {
    const percent = total > 0 ? (stage.ms / total) * 100 : 0
    console.log(
      `[PERF] ${'  '.repeat(stage.depth)}${stage.name} ${round(stage.ms)}ms ${percent.toFixed(1)}%`,
    )
  }

  for (const tool of tools) {
    const percent = total > 0 ? (tool.ms / total) * 100 : 0
    const out = tool.outputBytes != null ? ` out=${tool.outputBytes}B` : ''
    const attempt = tool.attempt != null ? `#${tool.attempt}` : ''
    console.log(`[PERF]   tool.${tool.name}${attempt} ${round(tool.ms)}ms${out} ${percent.toFixed(1)}%`)
  }
}

// Abre una corrida de medicion. El resumen se imprime al terminar la tarea.
export function perfRun(label, task) {
  if (!enabled) return task()

  const run = {
    label,
    startedAt: performance.now(),
    depth: 0,
    counters: new Map(),
    events: [],
  }

  return storage.run(run, async () => {
    try {
      return await task()
    } finally {
      printSummary(run)
    }
  })
}

// Mide una etapa (sincrona o asincrona) y la anida bajo la etapa en curso.
export async function perfStage(name, task, meta = {}) {
  if (!enabled) return task()

  const run = currentRun()
  if (!run) return task()

  const depth = run.depth
  run.depth += 1
  const startedAt = performance.now()

  try {
    return await task()
  } finally {
    run.depth = depth
    const ms = performance.now() - startedAt
    emit(run, {
      kind: 'stage',
      name,
      depth,
      ms,
      // `meta` puede ser una funcion para incluir datos que solo se conocen al
      // terminar (bytes descargados, intentos, velocidad...).
      meta: typeof meta === 'function' ? meta(ms) : meta,
    })
  }
}

// Mide una llamada a una herramienta externa (ffmpeg, ffprobe, yt-dlp...).
// `args` se registra completo y el intento se numera solo por herramienta.
export async function perfTool(name, args, meta, task) {
  if (!enabled) return task()

  const run = currentRun()
  if (!run) return task()

  // El #N numera todas las llamadas de esa herramienta en la corrida. Si la
  // llamada trae su propio intento (p. ej. la escalera de bitrates del audio),
  // se conserva como campo aparte en el detalle.
  const attempt = nextCount(run, `tool:${name}`)
  const startedAt = performance.now()
  const { outputBytes: declaredBytes, ...details } = meta || {}

  try {
    const result = await task()
    const outputBytes =
      declaredBytes ??
      (details.outputPath ? fileBytes(details.outputPath) : null) ??
      (details.outputDir ? dirBytes(details.outputDir) : null) ??
      (result?.stdout?.length ?? null)

    emit(run, {
      kind: 'tool',
      name,
      attempt,
      ms: performance.now() - startedAt,
      outputBytes,
      meta: { args, ...details },
    })
    return result
  } catch (error) {
    emit(run, {
      kind: 'tool',
      name,
      attempt,
      ms: performance.now() - startedAt,
      meta: { args, ...details, error: error.message },
    })
    throw error
  }
}
