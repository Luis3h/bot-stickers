// Se intenta el video completo, sin tope de duracion. Si no cabe con la calidad
// normal, se prueba la escalera extendida (como -c) antes de recortar a 30 s.
export const FALLBACK_DURATION = 30
export const MAX_STATIC_AUDIO_DURATION = 240
export const MAX_STICKER_BYTES = 950 * 1024
// WhatsApp reproduce el audio del sound sticker hasta ~950 KB. Por encima
// (~983 KB) el sticker llega pero el audio no suena ("no se pudo reproducir
// el audio"), asi que se deja margen bajo el limite observado. Es el tope para
// stickers estaticos (foto + audio), donde el audio es casi todo el payload.
export const MAX_AUDIO_BYTES = 950_000
// En un sound sticker animado el audio compite con el video: se lleva como
// maximo el 25% del limite (~220 KB). A 60 s eso son ~29 kbps (~210 KB) en vez
// de los ~531 KB (71 kbps) de antes, y el video recibe el resto.
export const AUDIO_BUDGET_RATIO = 0.25
export const AUDIO_BUDGET_CAP = 220 * 1024
export const AUDIO_BUDGET_BYTES = Math.min(
  AUDIO_BUDGET_CAP,
  Math.floor(MAX_STICKER_BYTES * AUDIO_BUDGET_RATIO),
)
// Opus en mono: 32k ya se escucha bien en el altavoz del celular. Los valores
// menores son la escalera de emergencia si el audio no cabe en el presupuesto.
export const AUDIO_BITRATES = [32, 28, 24, 20, 16, 12]
// Un video casi estatico se manda como foto + audio: el audio no compite con el
// video y usa todo el presupuesto del sticker estatico (~950 KB). Nunca se baja
// de 20 kbps para que no suene robotico; a ese piso caben ~5 minutos.
export const STATIC_AUDIO_MIN_KBPS = 20
export const MAX_STATIC_SOUND_SECONDS = Math.floor(
  ((MAX_AUDIO_BYTES * 8) / 1000 / STATIC_AUDIO_MIN_KBPS) * 0.92,
)
// El fotograma unico va en HD: pesa ~20-40 KB y se ve nitido, en vez de gastar
// el presupuesto en un video que no se mueve.
export const STATIC_FRAME_SIZE = 512
export const STATIC_FRAME_QUALITY = 80
// En altavoces de celular no se nota la diferencia y ahorra mucho peso:
// Opus a 24 kHz mono; AAC/MP3 a 22.05 kHz.
export const AUDIO_SAMPLE_RATES = { libopus: 24000, aac: 22050, libmp3lame: 22050 }
// Con el presupuesto nuevo, a 12 kbps (piso de Opus) caben ~2 minutos. Mas que
// eso no se conserva sin comerse el video, asi que se recorta solo el audio.
export const MAX_FULL_AUDIO_SECONDS = Math.floor((AUDIO_BUDGET_BYTES * 8) / 1000 / 12 * 0.92)
// Margen extra que se descuenta del presupuesto del video ademas del audio.
export const VIDEO_BUDGET_MARGIN = 16 * 1024
// Fluidez primero. Los videos cortos tienen mas presupuesto de peso por segundo,
// asi que pueden salir a FPS mas altos; los largos se mantienen en 15 fps.
// Antes todo iba a 10 fps (y, si no cabia, a 4 fps): un video de ~14 s se veia a tirones.
export const TARGET_STICKER_FPS = 15
export const SHORT_VIDEO_FPS = 24
export const SHORT_VIDEO_MAX_DURATION = 16 // videos de 14 s y menos salen a 24 fps
export const MEDIUM_VIDEO_FPS = 20
export const MEDIUM_VIDEO_MAX_DURATION = 24
export const MIN_SOURCE_FPS = 10
// Ultimo recurso cuando ni al piso de resolucion cabe: bajar de aqui ya se ve a tirones,
// pero es preferible a no mandar nada en un video largo y muy pesado.
export const MIN_FALLBACK_FPS = 8
// Para estimar el peso real de un video no hace falta codificarlo entero: se
// codifican un par de segundos a dos calidades y se calcula la relacion peso/calidad.
export const CALIBRATION_SIZE = 384
export const CALIBRATION_QUALITIES = [30, 15]
export const SAMPLE_SECONDS = 4
export const SAFETY_MARGIN = 0.92
export const QUALITY_GOOD = 20
export const QUALITY_FALLBACK = 12
export const QUALITY_MIN = 8
export const MAX_QUALITY = 55
// De mayor a menor: se prefiere la resolucion mas alta que aguante una calidad decente.
// 224 y 192 son el ultimo recurso para videos largos y pesados; el audio dura lo mismo.
export const RESOLUTIONS = [512, 448, 384, 320, 288, 256, 224, 192]
// Modo "duracion completa": antes de recortar a 30 s, se permite bajar aun mas la
// calidad para que videos de 2+ minutos quepan enteros. Se ve borroso y a tirones,
// pero conserva todo el video.
export const EXTENDED_RESOLUTIONS = [192, 160, 144, 128]
export const EXTENDED_QUALITY_MIN = 4
export const EXTENDED_FPS_STEPS = [8, 6, 5, 4]
export const NORMAL_FLOOR = { size: 192, fps: MIN_FALLBACK_FPS, quality: QUALITY_MIN }
export const EXTENDED_FLOOR = {
  size: EXTENDED_RESOLUTIONS[EXTENDED_RESOLUTIONS.length - 1],
  fps: EXTENDED_FPS_STEPS[EXTENDED_FPS_STEPS.length - 1],
  quality: EXTENDED_QUALITY_MIN,
}
// El nivel 6 de libwebp tarda ~30x mas y solo ahorra ~2% de peso; el 4 es el equilibrio
// para todo el flujo. El 6 se reserva para el pase de nitidez de clips muy cortos o
// con bucle (pocos fotogramas), donde si compensa el detalle extra por kilobyte.
export const WEBP_COMPRESSION_LEVEL = 4
export const FILL_COMPRESSION_LEVEL = 6
// A partir de 8 s el nivel 6 deja de compensar: una pasada de busqueda puede
// tardar minutos para ahorrar apenas unos KB.
export const SLOW_COMPRESSION_MAX_DURATION = 8
// Si un candidato valido ya ocupa el 75% del presupuesto, no se gasta otra
// codificacion en subir la calidad: el margen restante no se nota.
export const FILL_EARLY_EXIT_RATIO = 0.75
// Timeout de una pasada extra de busqueda cuando ya hay un candidato valido.
export const SEARCH_ENCODE_TIMEOUT_MS = 15000
// Si al sticker le sobran mas de 80 KB, ese espacio se cambia por nitidez.
export const FILL_MIN_FREE_BYTES = 80 * 1024
// Un solo reintento de nitidez: no se prueba una escalera de calidades.
export const FILL_MAX_QUALITY = 28
// En videos largos se arranca con un ajuste realista en vez de gastar
// codificaciones completas probando 15/12 fps que nunca caben.
export const LONG_VIDEO_MIN_DURATION = 25
export const VERY_LONG_VIDEO_MIN_DURATION = 40
export const LONG_VIDEO_PROFILE = { fps: 10, size: 224, quality: 18 }
export const VERY_LONG_VIDEO_PROFILE = { fps: 8, size: 192, quality: 14 }
