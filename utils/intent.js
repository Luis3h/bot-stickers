// Intenciones de lenguaje natural compartidas por el enrutador de comandos
// (utils/commands.js) y por las confirmaciones pendientes (commands/kick.js).
// Viven en su propio modulo para no crear un ciclo entre ambos archivos.

// Pedido directo de sticker.
const STICKER_NOUN = /\b(stickers?|stikers?|gif)\b/i

// "con movimiento", "animado", "animación", "anima", "animame", "animao":
// piden animacion aunque no digan "sticker". Se acepta cualquier forma de
// "anim*" para no depender de que la palabra venga bien escrita: "animao",
// "animame", "animarlo" y hasta "animacion" sin tilde deben contar.
const STICKER_MODIFIER = /\b(anim\w*|movimiento)\b/i

// "un video animado" es un video, no un sticker; "anima este video" o
// "hazlo con movimiento de este video" si piden convertirlo. La palabra
// "video" dentro de un enlace (p. ej. TikTok /video/123) no cuenta porque el
// enlace se retira antes de mirar la prosa.
const VIDEO_NOUN = /\bvideo\b/i
const CONVERT_VERB =
  /\b(haz|hazme|hazlo|hazla|hazmelo|hacer|conviert\w*|converti\w*|pasa(?:lo|me|la)?|p[aá]sa(?:lo|me|la)?|saca(?:le|lo|me)?|s[aá]ca(?:le|lo|me)?|crea(?:me|lo|la)?|arma(?:me|lo|la)?|pon(?:me|lo|le)?|deja(?:me|lo)?|anim(?:a|ame|alo|ala|arlo|arla|ar|ate|ense))\b/i

// Musica, para no mandar una cancion al comando de video.
const MUSIC_PATTERN = /\b(m[uú]sica|canci[oó]n(?:es)?|tema|audio|mp3|song|playlist|spotify)\b/i

// Verbos que por si solos ya piden reproducir audio ("play", "reproduce").
const MUSIC_VERB = /\b(play|reproduc\w*)\b/i

// Saludos y charla que traen verbos como "dame" pero no piden media.
const SMALL_TALK_PATTERN =
  /\b(bienvenid[oa]s?|buenos?\s+d[ií]as|buenas?\s+(?:tardes|noches)|idea(?:s)?|consejo(?:s)?|saludo(?:s)?|opini[oó]n)\b/i

export function hasStickerIntent(text) {
  const value = String(text || '')
  if (STICKER_NOUN.test(value)) return true
  const prose = value.replace(/https?:\/\/\S+/gi, ' ')
  if (!STICKER_MODIFIER.test(prose)) return false
  // "un video animado" (o "mándame el video animado") describe el video que
  // quieren, no un sticker. Si ademas hay un verbo de conversion, si es sticker.
  if (VIDEO_NOUN.test(prose) && !CONVERT_VERB.test(prose)) return false
  return true
}

export function hasMusicIntent(text) {
  return MUSIC_PATTERN.test(String(text || ''))
}

// Sin enlace, "dame/pon/busca" no bastan: hace falta nombrar musica/audio o
// pedir reproduccion. Asi "dame la bienvenida" o "dame una idea" no buscan cancion.
export function hasMusicRequest(text) {
  const value = String(text || '')
  if (MUSIC_PATTERN.test(value)) return true
  if (!MUSIC_VERB.test(value)) return false
  // "reproduce este video" es un video, no una cancion.
  return !VIDEO_NOUN.test(value)
}

// Charla/saludo que nunca debe convertirse en una busqueda de cancion.
export function isSmallTalkRequest(text) {
  const value = String(text || '')
  if (!value.trim()) return false
  if (hasMusicRequest(value)) return false
  return SMALL_TALK_PATTERN.test(value)
}

// Efectos de audio pedidos hablando normal ("satura este audio", "voz de
// ardilla y eco", "hazlo mas lento y grave"). Se traducen a los flags en ingles
// que entiende utils/audioEffects.js. Solo tienen sentido si hay un audio o
// video citado/adjunto: eso lo comprueba el enrutador de utils/commands.js.
const AUDIO_EFFECT_PATTERNS = [
  ['earrape', /\b(?:satura(?:r|do|da|ndo|ci[oó]n|lo|la)?|distorsiona(?:r|do|da|ndo|ci[oó]n|lo|la)?|distorsi[oó]n|earrape|revienta(?:r|lo|la)?|destroza(?:r|lo|la)?)\b/i],
  ['chipmunk', /\b(?:ardilla|chipmunk|pitufo|agud[oa]s?|chill[oó]n(?:a|es|as)?)\b/i],
  ['deep', /\b(?:grave|profund[oa]s?|demonio|demon|deep)\b/i],
  ['bass', /\b(?:graves|bajos|subgraves?|bass|bassboost)\b/i],
  ['echo', /\b(?:eco|echo|reverb|reverberaci[oó]n|reverberancia)\b/i],
  ['reverse', /\b(?:al\s+rev[eé]s|reversa|invertid[oa]|reverse|backwards?)\b/i],
  ['slow', /\b(?:lent[oa]s?|despacio|ralentiza(?:r|do|da|lo|la)?|slow)\b/i],
  ['fast', /\b(?:r[aá]pid[oa]s?|acelera(?:r|do|da|lo|la)?|acelerad[oa]|fast)\b/i],
]

export function audioEffectFlagsFromText(text) {
  const value = String(text || '')
  if (!value.trim()) return []

  const flags = []
  for (const [flag, pattern] of AUDIO_EFFECT_PATTERNS) {
    if (!flags.includes(flag) && pattern.test(value)) flags.push(flag)
  }
  return flags
}

export function hasAudioEffectIntent(text) {
  return audioEffectFlagsFromText(text).length > 0
}

// Extraer el audio puro de un video/sticker/audio citado o adjunto: "extrae el
// audio de este video", "pásalo a mp3", "saca el sonido de este sticker",
// "convierte este video a audio". Solo cuenta cuando hay salida de audio y un
// verbo de extraccion (o un pedido directo: "quiero el audio de este video").
// El enrutador comprueba ademas que haya media citado/adjunto.
const EXTRACT_AUDIO_VERB =
  /\b(extrae\w*|extraer|saca\w*|sacar|separa\w*|separar|obt[eé]n\w*|obtener|conviert\w*|convertir|exporta\w*|exportar)\b/i

const AUDIO_OUTPUT_NOUN = /\b(audio|sonido|pista|mp3|m[uú]sica)\b/i

// "pásalo a mp3", "pasa este video a audio": el verbo pasa solo cuenta si el
// destino es audio, para no secuestrar "pásame este audio a texto".
const PASS_TO_AUDIO =
  /\b(pasa\w*|p[aá]sa\w*)\b[^.!?\n]{0,25}\b(a|al|en)\s+(?:un\s+|el\s+)?(audio|mp3|formato\s+audio)\b/i

const ASK_FOR_AUDIO =
  /\b(dame|quiero|necesito)\b[^.!?\n]{0,40}\b(audio|sonido|pista|mp3)\b/i

// "mándame el mp3 de este video": solo cuando el destino es explícitamente MP3.
const ASK_FOR_MP3 =
  /\b(m[aá]ndame|env[ií]ame|p[aá]same)\b[^.!?\n]{0,40}\bmp3\b/i

// "convierte este video en un sticker con audio" pide un sticker, no un MP3.
const STICKER_RESULT = /\b(a|en|como)\s+(un|una|el|la|este|ese|mi|tu)?\s*stickers?\b/i

export function hasExtractAudioIntent(text) {
  const value = String(text || '')
  if (!value.trim()) return false
  if (!AUDIO_OUTPUT_NOUN.test(value)) return false
  if (STICKER_RESULT.test(value)) return false
  return EXTRACT_AUDIO_VERB.test(value) || PASS_TO_AUDIO.test(value) || ASK_FOR_AUDIO.test(value) || ASK_FOR_MP3.test(value)
}

// Insultos y carrilla. No hace falta acertar a quién van dirigidos: el prompt
// aclara que solo se contraataca si el golpe es hacia el bot.
const INSULT_PATTERN = new RegExp(
  '\\b(' +
    [
      'in[uú]til', 'idiota', 'imb[eé]cil', 'est[uú]pid[oa]s?', 'tont[oa]s?', 'tarad[oa]s?',
      'brut[oa]s?', 'menso', 'mensa', 'pendej[oa]s?', 'gilipollas', 'cabr[oó]n(?:a|es|as)?',
      'maric[oó]n(?:a|es|as)?', 'put[oa]s?', 'hijueputa', 'hijodeputa', 'malparid[oa]s?',
      'gonorrea', 'mierda', 'basura', 'perdedor(?:a|es|as)?', 'bob[oa]s?', 'payas[oa]s?',
      'animal(?:es)?', 'gord[oa]s?', 'enano', 'enana', 'gay', 'l[aá]rgate', 'c[aá]llate',
      'callate', 'no sirves', 'das asco', 'me das asco', 'apestas?', 'carechimba',
      'pirobo', 'chupapija', 'muert[oa] de hambre',
    ].join('|') +
    ')\\b',
  'i',
)

export function hasInsultIntent(text) {
  return INSULT_PATTERN.test(String(text || ''))
}
