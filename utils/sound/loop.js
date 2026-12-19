// Ajusta el rango pedido a lo que existe en el video. Si solo dieron inicio,
// termina donde acaba el video. Un rango vacio o invertido es un error claro.
import config from '../../config.js'
import { analyzeVideoLoop } from '../loopdetect.js'
import { codedError } from './media.js'

export function clipWindow(sourceDuration, options = {}) {
  const total = Number(sourceDuration) || 0
  let start = Number(options.start)
  let end = Number(options.end)

  if (!Number.isFinite(start) || start < 0) start = 0
  if (!Number.isFinite(end) || end <= 0) end = total

  // Se recorta al video en vez de fallar: ".ss 10" en un video de 8 s deja 0 s,
  // pero ".ss 500" en un video de 600 s simplemente empieza en 500 y va al final.
  start = Math.min(start, total)
  end = Math.min(end, total)

  if (!(end > start)) {
    throw codedError(
      'BAD_RANGE',
      `El rango ${start}s-${end}s no es valido para un video de ${total.toFixed(1)}s`,
    )
  }

  return { start, duration: end - start }
}

// Muchos videos repiten el mismo tramo una y otra vez (sobre todo los que salen
// de TikTok/YouTube). En el sticker sobra con un ciclo: WhatsApp lo repite solo.
// Si el analisis falla, se mantiene el comportamiento anterior (video completo).
export async function detectLoop(inputPath, clip, { searchLoop = true } = {}) {
  if (config.soundSticker?.loopTrim === false) return { loop: null, almostStatic: false }

  try {
    const result = await analyzeVideoLoop(inputPath, {
      start: clip.start,
      duration: clip.duration,
      searchLoop,
    })

    // El detector avisa cuando el video no se mueve: no hay bucle que buscar,
    // pero el llamador puede tratarlo como foto + audio.
    if (result?.almostStatic) return { loop: null, almostStatic: true }

    return { loop: result || null, almostStatic: false }
  } catch (error) {
    console.log(`[SS] no pude analizar el bucle del video: ${error.message}`)
    return { loop: null, almostStatic: false }
  }
}

export function loopVideoDuration(loop, fallback) {
  if (!loop) return fallback
  return Math.min(fallback, Math.max(1, loop.videoDuration))
}
