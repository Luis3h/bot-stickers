import fs from 'node:fs'
import path from 'node:path'
import config from '../../config.js'
import { perfStage } from '../perf.js'
import { removeTempDir } from '../temp.js'
import {
  AUDIO_BUDGET_BYTES,
  FALLBACK_DURATION,
  MAX_AUDIO_BYTES,
  MAX_FULL_AUDIO_SECONDS,
  MAX_STATIC_AUDIO_DURATION,
  MAX_STICKER_BYTES,
  TARGET_STICKER_FPS,
} from './constants.js'
import {
  fitCeilingDuration,
  fitFullDuration,
  fitNormalDuration,
  fitWebp,
  fitWebpWithFallback,
  withEncodeCache,
} from './encode.js'
import { clipWindow, detectLoop, loopVideoDuration } from './loop.js'
import {
  almostStaticPlan,
  audioBitrateAttempts,
  buildWebp,
  codedError,
  encodeAudio,
  extractFrame,
  probe,
  videoBudgetFor,
  webpFrameCount,
} from './media.js'

export async function buildAnimatedSticker(video, options = {}) {
  return withEncodeCache(() => buildAnimatedStickerRun(video, options))
}

async function buildAnimatedStickerRun(video, options = {}) {
  if (!video || video.length === 0) {
    throw codedError('EMPTY', 'El video esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-silent-'))

  try {
    const inputPath = path.join(dir, 'input')
    fs.writeFileSync(inputPath, video)

    const info = await probe(inputPath)

    if (!info.hasVideo) {
      throw codedError('NO_VIDEO', 'El archivo no es un video')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del video')
    }

    const clip = clipWindow(info.duration, options)
    const { loop } = await detectLoop(inputPath, clip)
    const videoDuration = loopVideoDuration(loop, clip.duration)
    // El sub-clip puede empezar despues de la intro; el audio (si hay) no se mueve.
    const videoStart = clip.start + (loop?.videoStart || 0)

    if (loop) {
      console.log(
        `[SS] bucle detectado: ${loop.loopSeconds.toFixed(2)}s x${loop.cycles.toFixed(1)}; video ${clip.duration.toFixed(2)}s -> ${videoDuration.toFixed(2)}s`,
      )
    }

    const fit = await fitWebpWithFallback(inputPath, videoDuration, info.fps, {
      ...options,
      start: videoStart,
    })
    const webp = fit.webp

    if (webpFrameCount(webp.sticker) <= 1) {
      throw codedError('WEBP_STATIC', 'El sticker quedo estatico; no se envia')
    }

    logSticker({
      duration: fit.duration,
      fps: fit.fps,
      quality: fit.quality,
      size: fit.size,
      bytes: webp.sticker.length,
    })

    return {
      sticker: webp.sticker,
      isAnimated: true,
      width: webp.width,
      height: webp.height,
    }
  } finally {
    removeTempDir(dir)
  }
}

export async function buildSoundSticker(video, options = {}) {
  return withEncodeCache(() => buildSoundStickerRun(video, options))
}

async function buildSoundStickerRun(video, options = {}) {
  if (!video || video.length === 0) {
    throw codedError('EMPTY', 'El video esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-'))

  try {
    const inputPath = path.join(dir, 'input')
    await perfStage('write.input', () => fs.writeFileSync(inputPath, video), {
      bytes: video.length,
    })

    const info = await perfStage('probe', () => probe(inputPath))

    if (!info.hasVideo) {
      throw codedError('NO_VIDEO', 'El archivo no es un video')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del video')
    }

    const clip = clipWindow(info.duration, options)
    const start = clip.start

    // Si el fin pedido supera lo que dura el video, el audio no puede llegar
    // hasta ahi: dejarlo en el log evita que parezca que el rango se ignoro.
    const requestedEnd = Number(options.end)
    if (Number.isFinite(requestedEnd) && requestedEnd > clip.start + clip.duration + 0.05) {
      console.log(
        `[SS] pediste audio hasta ${requestedEnd.toFixed(2)}s pero el video dura ${info.duration.toFixed(2)}s: solo hay ${clip.duration.toFixed(2)}s desde ${clip.start.toFixed(2)}s`,
      )
    }

    // Si el video repite un tramo, se codifica solo la intro + un ciclo y el
    // audio se limita a esa animacion. Con un rango explicito no se busca
    // bucle: el tramo pedido manda y audio y video cubren lo mismo.
    const explicitRange = options.start != null || options.end != null
    const { loop, almostStatic } = await perfStage('loop.detect', () =>
      detectLoop(inputPath, clip, { searchLoop: !explicitRange }),
    )
    const videoDuration = loopVideoDuration(loop, clip.duration)
    // En un sub-clip el video empieza en el ciclo repetido; audio y video
    // arrancan en el inicio del tramo pedido.
    const videoStart = start + (loop?.videoStart || 0)
    // Un video casi estatico es, en la practica, una foto: el audio puede usar
    // todo el presupuesto del sticker estatico (~950 KB) en vez del 25% del
    // animado, y se conservan varios minutos en vez de recortar a ~2 min.
    const staticPlan = almostStatic ? almostStaticPlan(clip.duration) : null
    // El audio nunca dura mas que la animacion: WhatsApp reproduce el sticker
    // completo, no un audio largo sobre un video corto.
    let audioDuration = Math.min(clip.duration, videoDuration)

    if (loop) {
      console.log(
        `[SS] bucle detectado: ${loop.loopSeconds.toFixed(2)}s x${loop.cycles.toFixed(1)}; video ${clip.duration.toFixed(2)}s -> ${videoDuration.toFixed(2)}s (audio ${audioDuration.toFixed(2)}s)`,
      )
    }

    const maxAudioSeconds = staticPlan ? staticPlan.seconds : MAX_FULL_AUDIO_SECONDS
    if (audioDuration > maxAudioSeconds) {
      console.log(
        `[SS] el audio supera el presupuesto del sticker; se recorta a ${maxAudioSeconds}s`,
      )
      audioDuration = maxAudioSeconds
    }

    // El audio se codifica primero: su peso se descuenta del limite antes de
    // comprimir el video, asi el bucle de compresion sabe exactamente cuanto
    // puede gastar y sube resolucion/FPS en vez de quedarse en el piso.
    const audioBudget = staticPlan ? staticPlan.audioBudget : AUDIO_BUDGET_BYTES
    const audioMinKbps = staticPlan ? staticPlan.audioMinKbps : 12
    let encoded = info.hasAudio
      ? await perfStage('audio.encode', () =>
        encodeAudio(
          inputPath,
          audioDuration,
          dir,
          audioBitrateAttempts(audioDuration, audioBudget, audioMinKbps),
          start,
          audioBudget,
        ),
      )
      : null
    const videoBudget = videoBudgetFor(encoded ? encoded.buffer.length : 0)

    let fit
    if (staticPlan) {
      // Sin movimiento no se codifica video: un solo fotograma en HD como sticker
      // estatico. El audio ya se llevo el presupuesto completo.
      const frame = await perfStage('frame.extract', () =>
        extractFrame(inputPath, videoStart, dir, staticPlan.frame.size),
      )
      const webp = await perfStage('webp.build', () =>
        buildWebp(
          frame,
          Math.max(1, audioDuration),
          1,
          staticPlan.frame.quality,
          MAX_STICKER_BYTES,
        ),
      )
      fit = {
        webp,
        duration: 0.1,
        fps: 1,
        quality: staticPlan.frame.quality,
        size: staticPlan.frame.size,
      }
    } else {
      try {
        if (videoDuration > FALLBACK_DURATION) {
          fit = await perfStage('video.fit', () =>
            options.prioritizeDuration
              ? fitFullDuration(inputPath, videoDuration, info.fps, videoStart, videoBudget)
              : fitNormalDuration(inputPath, videoDuration, info.fps, videoStart, videoBudget),
          )
        } else {
          fit = await perfStage('video.fit', () =>
            fitWebp(inputPath, videoDuration, info.fps, {
              start: videoStart,
              budgetBytes: videoBudget,
            }),
          )
        }
      } catch (error) {
        if (error?.code !== 'STICKER_TOO_BIG' || videoDuration <= FALLBACK_DURATION) throw error

        // Sin bucle, el video completo solo cabe bajando muchisimo la calidad y se
        // ve borroso. Se prefiere conservar el mayor tramo que si entre a la
        // escalera normal: el audio sigue completo y el sticker se ve bien.
        // Con -c se mantiene la duracion completa aunque se vea con menos calidad.
        if (!options.prioritizeDuration) {
          try {
            fit = await perfStage('video.fit.ceiling', () =>
              fitCeilingDuration(
                inputPath,
                videoDuration,
                info.fps,
                videoStart,
                videoBudget,
              ),
            )
          } catch (ceilingError) {
            if (ceilingError?.code !== 'STICKER_TOO_BIG') throw ceilingError
          }
        }

        if (!fit) {
          const fallback = Math.max(1, Math.min(videoDuration, FALLBACK_DURATION))
          console.log(
            `[SS] el video no cupo a ${videoDuration.toFixed(2)}s, reintento a ${fallback.toFixed(2)}s (el audio sigue completo)`,
          )
          fit = await perfStage('video.fit.fallback', () =>
            fitWebp(inputPath, fallback, info.fps, {
              start: videoStart,
              budgetBytes: videoBudget,
            }),
          )
        }
      }
    }

    const webp = fit.webp

    // El plan estatico es el unico caso valido con un solo fotograma (video
    // realmente congelado). Cualquier otro resultado sin animacion es un fallo.
    if (!staticPlan && webpFrameCount(webp.sticker) <= 1) {
      throw codedError('WEBP_STATIC', 'El sticker quedo estatico; no se envia')
    }

    // El ajuste del video pudo recortarlo mas que la animacion prevista (por
    // peso): el audio se recodifica para no quedar mas largo que el sticker.
    if (!staticPlan && encoded && fit.duration + 0.05 < encoded.duration) {
      console.log(
        `[SS] el video quedo en ${fit.duration.toFixed(2)}s; recorto el audio de ${encoded.duration.toFixed(2)}s para que coincida`,
      )
      encoded = await perfStage('audio.retrim', () =>
        encodeAudio(
          inputPath,
          fit.duration,
          dir,
          audioBitrateAttempts(fit.duration, audioBudget, audioMinKbps),
          start,
          audioBudget,
        ),
      )
    }

    if (encoded && audioDuration - encoded.seconds > 1) {
      console.log(
        `[SS] el audio del video solo tenia ${encoded.seconds}s de los ${audioDuration.toFixed(2)}s pedidos`,
      )
    }

    logSticker({
      duration: fit.duration,
      fps: fit.fps,
      quality: fit.quality,
      size: fit.size,
      bytes: webp.sticker.length,
      audioSeconds: encoded ? encoded.seconds : 0,
      audioBytes: encoded ? encoded.buffer.length : 0,
      audioKbps: encoded ? encoded.kbps : 0,
    })

    return {
      sticker: webp.sticker,
      isAnimated: webp.isAnimated,
      width: webp.width,
      height: webp.height,
      audio: encoded ? encoded.buffer : null,
      seconds: encoded ? encoded.seconds : 0,
      duration: fit.duration,
      audioDuration,
      loopDetected: Boolean(loop),
    }
  } finally {
    await perfStage('cleanup', () => removeTempDir(dir))
  }
}
export async function buildStaticSoundSticker(image, audio) {
  if (!image || image.length === 0) {
    throw codedError('EMPTY_IMAGE', 'La foto esta vacia')
  }

  if (!audio || audio.length === 0) {
    throw codedError('EMPTY_AUDIO', 'El audio esta vacio')
  }

  fs.mkdirSync(config.paths.temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(config.paths.temp, 'ss-'))

  try {
    const audioPath = path.join(dir, 'audio')
    await perfStage('write.input', () => fs.writeFileSync(audioPath, audio), {
      bytes: audio.length,
    })

    const info = await perfStage('probe', () => probe(audioPath))

    if (!info.hasAudio) {
      throw codedError('NO_AUDIO', 'El archivo no tiene audio')
    }

    if (!(info.duration > 0)) {
      throw codedError('NO_DURATION', 'No pude leer la duracion del audio')
    }

    const duration = Math.max(1, Math.min(info.duration, MAX_STATIC_AUDIO_DURATION))
    const webp = await perfStage('webp.build', () =>
      buildWebp(image, duration, TARGET_STICKER_FPS, 70, MAX_STICKER_BYTES),
    )
    const audioParts = await perfStage('audio.encode', () =>
      encodeAudio(
        audioPath,
        duration,
        dir,
        audioBitrateAttempts(duration, MAX_AUDIO_BYTES),
      ),
    )

    console.log(
      `[SS] duracion=${duration.toFixed(2)}s bitrate=${audioParts.kbps}k pesoAudio=${audioParts.buffer.length} bytes`,
    )

    return {
      sticker: webp.sticker,
      isAnimated: Boolean(webp.isAnimated),
      width: webp.width,
      height: webp.height,
      audio: audioParts.buffer,
      seconds: audioParts.seconds,
      duration,
    }
  } finally {
    await perfStage('cleanup', () => removeTempDir(dir))
  }
}
function logSticker({
  duration,
  fps,
  quality,
  size,
  bytes,
  audioSeconds = 0,
  audioBytes = 0,
  audioKbps = 0,
}) {
  const audioSize = audioBytes
    ? `${Math.round(audioBytes / 1024)}KB${audioKbps ? ` @ ${audioKbps}k mono` : ''}`
    : ''
  const audio = audioSeconds ? ` audio=${audioSeconds}s${audioSize ? `(${audioSize})` : ''}` : ''
  console.log(
    `[SS] duracion=${duration.toFixed(2)}s${audio} fps=${fps} calidad=${quality} resolucion=${size}px peso=${bytes} bytes`,
  )
}
