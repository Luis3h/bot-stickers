import config from '../config.js'

// Herramientas que la IA puede llamar. Se construyen a partir del registro de
// comandos para que cualquier comando nuevo quede disponible sin tocar ia.js.

// La herramienta de sticker con sonido tiene parametros propios (inicio/fin)
// para que la IA entienda "del segundo 10 al 20" sin que el usuario use comandos.
export function stickerTool() {
  return {
    type: 'function',
    function: {
      name: 'ss',
      description:
        'Crea un sticker animado CON SONIDO a partir de un video citado/adjunto o de un enlace de YouTube/TikTok. ' +
        'Usala cuando pidan un sticker con sonido, "sticker de este video", "ponle audio al video", etc. ' +
        'Si el video no cabe entero con buena calidad, conserva el mayor tramo posible (el audio sigue completo); priorizar_duracion fuerza la duracion completa. ' +
        'Convierte los tiempos naturales a segundos: "del segundo 10 al 20" -> inicio=10, fin=20; ' +
        '"desde el minuto 1" -> inicio=60; "los primeros 15 segundos" -> inicio=0, fin=15; "hasta el segundo 30" -> inicio=0, fin=30; ' +
        '"hasta el minuto 1:59" -> fin=119 (1:59 es m:ss); "1:02:03" -> 3723 (h:mm:ss). ' +
        'Si solo dan el inicio, omite fin para que llegue hasta el final. ' +
        'Usa enlace solo si el usuario pasa un link; si cita o adjunta el video, deja enlace vacio.',
      parameters: {
        type: 'object',
        properties: {
          enlace: {
            type: 'string',
            description: 'Enlace de YouTube o TikTok. Vacio si el video esta citado o adjunto en el mensaje.',
          },
          inicio: {
            type: 'number',
            description: 'Segundo donde empieza el sticker. 0 o vacio = desde el inicio del video.',
          },
          fin: {
            type: 'number',
            description: 'Segundo donde termina el sticker. Vacio = hasta el final del video.',
          },
          priorizar_duracion: {
            type: 'boolean',
            description: 'true si piden conservar todo el video aunque se vea con menos calidad (equivale a -c). Por defecto se conserva el mayor tramo posible con buena calidad.',
          },
          completo: {
            type: 'boolean',
            description: 'Alias de priorizar_duracion: true si dicen "completo", "entero" o "todo el video".',
          },
          nombre: {
            type: 'string',
            description: 'Nombre para guardar el sticker (opcional).',
          },
        },
        required: [],
      },
    },
  }
}

// Efectos de audio: la IA traduce la peticion ("ponle voz de ardilla y eco") a
// los flags en ingles de .audio, que ya sabe procesar audio citado o adjunto.
export function audioTool() {
  return {
    type: 'function',
    function: {
      name: 'audio',
      description:
        'Aplica efectos a una nota de voz, audio o video citado/adjunto y devuelve el resultado como nota de voz. ' +
        'Úsala cuando pidan saturar, distorsionar, poner voz de ardilla o grave, eco, reverb, más graves, al revés, ' +
        'más rápido o más lento un audio o nota de voz. ' +
        'Traduce la petición a flags en inglés separados por espacios: earrape/saturate/distort, bass/bassboost, ' +
        'echo/reverb, reverse, chipmunk/high (pitch 1.4), deep/demon/low (pitch 0.75), fast (speed 1.4), ' +
        'slow (speed 0.75), pitch <0.5-2>, speed/tempo <0.5-2>. ' +
        'Alias del comando: .fx, .voice. ' +
        'Si el audio está citado o adjunto, no mandes rutas ni enlaces.',
      parameters: {
        type: 'object',
        properties: {
          efectos: {
            type: 'string',
            description:
              'Flags en inglés separados por espacios, en cualquier orden. Ej: "earrape echo", "chipmunk slow", "pitch 1.25".',
          },
        },
        required: ['efectos'],
      },
    },
  }
}

// Extraer el audio de un video/sticker/audio citado o adjunto: la IA traduce
// "pásalo a mp3" o "saca el sonido de este sticker" a la herramienta .mp3.
export function extractAudioTool() {
  return {
    type: 'function',
    function: {
      name: 'mp3',
      description:
        'Extrae el audio puro de un video, sticker, nota de voz o audio citado/adjunto y lo envía como MP3 descargable (192 kbps). ' +
        'Úsala cuando pidan "extrae el audio de este video", "pásalo a mp3", "saca el sonido de este sticker" o ' +
        '"convierte este video a audio". Si el archivo no trae pista de audio (sticker estático o video mudo), ' +
        'la herramienta responde que no hay audio: nunca digas que lo enviaste. ' +
        'Alias del comando: .tomp3, .extractaudio.',
      parameters: {
        type: 'object',
        properties: {
          nombre: {
            type: 'string',
            description:
              'Nombre opcional para el archivo MP3 (ej. "mi rola"). Vacío = audio-pixelbot.mp3.',
          },
        },
        required: [],
      },
    },
  }
}

// La encuesta tiene parámetros propios para que el modelo no tenga que inventar
// el formato con pipes al hablarlo: pregunta + lista de opciones.
export function pollTool() {
  return {
    type: 'function',
    function: {
      name: 'poll',
      description:
        'Crea una encuesta nativa y seleccionable de WhatsApp. Usala cuando pidan una encuesta, votación o poll. ' +
        'Da una pregunta corta y entre 2 y 12 opciones claras.',
      parameters: {
        type: 'object',
        properties: {
          pregunta: { type: 'string', description: 'Pregunta de la encuesta.' },
          opciones: {
            type: 'array',
            items: { type: 'string' },
            description: 'Entre 2 y 12 opciones distintas para votar.',
          },
        },
        required: ['pregunta', 'opciones'],
      },
    },
  }
}

// Votar en una encuesta: la opcion puede llegar como texto, numero o emoji.
export function pollVoteTool() {
  return {
    type: 'function',
    function: {
      name: 'votar_encuesta',
      description:
        'Vota en la encuesta abierta más reciente del chat (o en la indicada por id) y luego confirma por cuál opción votó. ' +
        'Úsala cuando pidan votar en una encuesta o elegir una opción de una encuesta activa. ' +
        'La opción puede ser el texto exacto, su número (1, 2...) o el emoji de la lista (1️⃣, 2️⃣...). ' +
        'Si no hay encuesta abierta, no inventes una: avisa que no hay.',
      parameters: {
        type: 'object',
        properties: {
          opcion: {
            type: 'string',
            description: 'Opción por la que votar: texto, número (1-based) o emoji de la lista.',
          },
          encuesta_id: {
            type: 'number',
            description: 'Id de la encuesta si piden votar en una específica. Vacío = la más reciente del chat.',
          },
        },
        required: ['opcion'],
      },
    },
  }
}

// Reenvio nativo: el mensaje citado (texto, imagen, video, sticker, audio,
// documento...) o, si no hay cita, un mensaje reciente del mismo chat.
export function forwardTool() {
  return {
    type: 'function',
    function: {
      name: 'reenviar_mensaje',
      description:
        'Reenvía al mismo chat un mensaje que ya existe. Úsala cuando pidan reenviar, pasar de nuevo o repetir un mensaje ("reenvía esto", "mándalo otra vez", "pasa ese sticker"). ' +
        'Si el usuario citó un mensaje, se reenvía ese (funciona con texto y multimedia: imagen, video, sticker, audio, documento). ' +
        'Si no hay cita, llena "busqueda" con palabras del contenido o del tipo que quieren reenviar y se busca el mensaje reciente más nuevo que coincida; si no indicas búsqueda, se reenvía el último mensaje reciente del chat. ' +
        'No la uses para mandar un mensaje nuevo: solo para repetir uno existente.',
      parameters: {
        type: 'object',
        properties: {
          busqueda: {
            type: 'string',
            description:
              'Texto o tipo del mensaje a reenviar cuando no hay uno citado (ej. "el sticker", "hola", "la imagen"). Vacío = el último mensaje reciente del chat.',
          },
        },
        required: [],
      },
    },
  }
}

function commandTool(command) {
  const usage = command.usage ? ` Uso: ${command.usage}.` : ''
  const aliases = Array.isArray(command.aliases) && command.aliases.length
    ? ` Alias: ${command.aliases.map((alias) => `.${alias}`).join(', ')}.`
    : ''
  return {
    type: 'function',
    function: {
      name: command.name,
      description:
        (command.description || `Ejecuta el comando .${command.name} del bot.`) +
        usage +
        aliases +
        (command.ai === false ? ' (Solo para el creador).' : ''),
      parameters: {
        type: 'object',
        properties: {
          args: {
            type: 'string',
            description:
              `Texto que iria despues de .${command.name}: ej. un enlace, un nombre o un texto. Vacio si el comando no necesita nada.`,
          },
        },
        required: [],
      },
    },
  }
}

function pcTools() {
  return [
    {
      type: 'function',
      function: {
        name: 'pc_listar',
        description:
          'Lista archivos y carpetas dentro del proyecto bot-stickers. Usala para ubicar archivos antes de leer/editar.',
        parameters: {
          type: 'object',
          properties: {
            dir: { type: 'string', description: 'Carpeta relativa al proyecto (ej. ".", "commands", "utils").' },
            pattern: { type: 'string', description: 'Filtro opcional por nombre (substring).' },
          },
          required: [],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pc_leer',
        description:
          'Lee un archivo de texto del proyecto bot-stickers. Usala antes de editar para copiar el texto exacto.',
        parameters: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Ruta del archivo relativa al proyecto.' },
            offset: { type: 'number', description: 'Linea inicial (1-based).' },
            limit: { type: 'number', description: 'Cantidad de lineas a leer (max 400).' },
          },
          required: ['file'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pc_buscar',
        description:
          'Busca texto dentro de los archivos del proyecto bot-stickers. Util para localizar donde cambiar algo.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Texto a buscar.' },
            dir: { type: 'string', description: 'Carpeta relativa donde buscar (por defecto ".").' },
            maxResults: { type: 'number', description: 'Maximo de coincidencias (defecto 30).' },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pc_editar',
        description:
          'Edita un archivo del proyecto reemplazando un fragmento exacto. SOLO para el creador y SOLO dentro del proyecto. Requiere confirmacion del usuario antes de aplicar: la accion queda pendiente y el usuario debe responder "si". Usa oldString exactamente como aparece en el archivo.',
        parameters: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Ruta del archivo relativa al proyecto.' },
            oldString: { type: 'string', description: 'Texto exacto a reemplazar (copia del archivo).' },
            newString: { type: 'string', description: 'Nuevo texto.' },
            replaceAll: { type: 'boolean', description: 'Reemplazar todas las ocurrencias (default false).' },
          },
          required: ['file', 'oldString', 'newString'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pc_escribir',
        description:
          'Crea o sobrescribe un archivo del proyecto. SOLO para el creador y SOLO dentro del proyecto. Requiere confirmacion del usuario antes de aplicar. Prefiere pc_editar para cambios parciales.',
        parameters: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Ruta del archivo relativa al proyecto.' },
            content: { type: 'string', description: 'Contenido completo del archivo.' },
            overwrite: { type: 'boolean', description: 'Permitir sobrescribir si ya existe.' },
          },
          required: ['file', 'content'],
        },
      },
    },
  ]
}

export function buildTools(
  commands,
  {
    allowPcTools = false,
    allowRestrictedTools = false,
    searchEnabled = config.search?.enabled !== false,
  } = {},
) {
  const list = commands || []
  const tools = list
    .filter((command) => allowRestrictedTools || command.ai !== false)
    .filter((command) => command.name !== 'ss' && command.name !== 'poll' && command.name !== 'audio' && command.name !== 'mp3')
    .map(commandTool)

  const hasStickerCommand = list.some(
    (command) => command.name === 'ss' && (allowRestrictedTools || command.ai !== false),
  )
  if (hasStickerCommand) tools.push(stickerTool())

  const hasAudioCommand = list.some(
    (command) => command.name === 'audio' && (allowRestrictedTools || command.ai !== false),
  )
  if (hasAudioCommand) tools.push(audioTool())

  const hasPollCommand = list.some(
    (command) => command.name === 'poll' && (allowRestrictedTools || command.ai !== false),
  )
  if (hasPollCommand) tools.push(pollTool(), pollVoteTool())

  const hasMp3Command = list.some(
    (command) => command.name === 'mp3' && (allowRestrictedTools || command.ai !== false),
  )
  if (hasMp3Command) tools.push(extractAudioTool())

  tools.push(forwardTool())

  if (searchEnabled) {
    tools.push({
      type: 'function',
      function: {
        name: 'buscar',
        description:
          'Busca en internet informacion actualizada: noticias, datos recientes, precios, fechas o cualquier cosa que no sepas con certeza. Usala cuando la respuesta dependa de informacion actual.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Lo que hay que buscar.' },
          },
          required: ['query'],
        },
      },
    })
  }

  tools.push({
    type: 'function',
    function: {
      name: 'generar_imagen',
      description: 'Genera una imagen con IA a partir de una descripcion. Usala cuando el usuario pida dibujar, generar una imagen/foto, imaginar algo o hacer un sticker de algo que no es un link.',
      parameters: {
        type: 'object',
        properties: {
          description: { type: 'string', description: 'Descripcion de la imagen a generar.' },
          asSticker: { type: 'boolean', description: 'Si debe enviarse como sticker en vez de foto.' },
        },
        required: ['description'],
      },
    },
  })

  if (allowPcTools && config.ai?.pcTools?.enabled !== false) {
    tools.push(...pcTools())
  }

  return tools
}

// Nombres/expresiones con los que la gente pide cada herramienta hablando normal.
// El orden importa: lo mas especifico va primero ("sticker de texto" antes que "sticker").
const TOOL_ALIASES = [
  ['reenviar_mensaje', /\b(?:reenv[ií]|forward)\w*|\b(?:pasa|manda|env[ií]a)(?:lo|me|r)?\s+(?:esto|eso)\s+(?:de\s+nuevo|otra\s+vez)\b/i],
  ['write', /\b(?:sticker\s+de\s+texto|texto\s+en\s+sticker|sticker\s+con\s+texto)\b/i],
  ['mp3', /\b(?:a|en)\s+mp3\b|\b(?:extrae|extraer|separa\w*|saca\w*)\b[^.?!\n]{0,40}\b(?:audio|sonido|pista|mp3|m[uú]sica)\b|\b(?:dame|quiero|necesito|m[aá]ndame|env[ií]ame)\b[^.?!\n]{0,40}\b(?:audio|sonido|pista|mp3)\b/i],
  ['fotoaudio', /\bfoto\b[^.?!\n]{0,30}\baudio\b|\baudio\b[^.?!\n]{0,30}\bfoto\b/i],
  ['ss', /\bsticker\b/i],
  ['tiktok', /\btiktok\b/i],
  ['youtube', /\byoutube\b/i],
  ['generar_imagen', /\b(?:imagen|foto|dibuj\w*|ilustra\w*)\b/i],
  ['qr', /\b(?:c[oó]digo\s+qr|qr)\b/i],
  ['clima', /\b(?:clima|temperatura|pron[oó]stico)\b/i],
  ['setrules', /\b(?:cambia|cambiar|actualiza\w*|pon|edita\w*)\b[^.?!\n]{0,20}\breglas\b/i],
  ['rules', /\breglas\b/i],
  ['bienvenida', /\bbienvenida\b/i],
  ['votar_encuesta', /\b(?:vota(?:r|le|ndo)?|voto)\b/i],
  ['poll', /\b(?:encuestas?|votaci[oó]n|poll)\b/i],
  ['traducir', /\b(?:traduc\w*|traducci[oó]n)\b/i],
  ['afk', /\bafk\b/i],
  ['ship', /\bship\b/i],
  ['ruleta', /\bruleta\b/i],
  ['audio', /\b(?:satura\w*|distorsiona\w*|earrape|reverb|eco|echo|ardilla|chipmunk|al\s+rev[eé]s|reverse|grave|graves|bajos|bass|lento|despacio|r[aá]pid[oa]|acelera\w*)\b/i],
  ['tts', /\b(?:tts|nota\s+de\s+voz|texto\s+a\s+voz)\b/i],
]

export function inferRequestedTool(question, toolNames = []) {
  const available = new Set(toolNames)
  const text = String(question || '')

  for (const [name, pattern] of TOOL_ALIASES) {
    if (available.has(name) && pattern.test(text)) return name
  }

  return null
}

const ACTION_VERB =
  /\b(?:crea|crear|cr[eé]a|haz|hazme|hacer|genera|gen[eé]rame|arma|manda|m[aá]ndame|env[ií]a|env[ií]ame|dame|pon|ponme|convierte|extrae|extraer|separa\w*|traduce|consulta|muestra|mu[eé]strame|saca|busca|quiero|necesito|vota(?:r|le|ndo)?|reenv[ií]a|reenviar|forward)\b/i
const INFO_QUESTION =
  /\b(?:qu[eé]\s+es|q\s+es|c[oó]mo\s+(?:funciona|se\s+(?:hace|usa))|para\s+qu[eé])\b/i
const DIRECT_ACTION = /\b(?:haz|hazme|crea|genera|manda|env[ií]a|pon|dame)\b/i

export function requestsAction(text) {
  const value = String(text || '')
  if (!ACTION_VERB.test(value)) return false
  if (INFO_QUESTION.test(value) && !DIRECT_ACTION.test(value)) return false
  return true
}

// Frases con las que el modelo afirma que ya hizo algo. Solo se usan como red de
// seguridad: si no hubo llamada real a una herramienta, la accion NO se hizo.
// Ojo: no se usa \b al final cuando la ultima letra puede llevar tilde (á, é,
// í, ó): en JavaScript una vocal acentuada no cuenta como caracter de palabra
// y el limite fallaria justo despues de "está", "envié", "quedó", etc.
const CLAIM_PATTERNS = [
  /\b(?:ah[ií]|aqu[ií])\s+(?:tienes|est[aá]|te\s+(?:dejo|mando|env[ií]o))/i,
  /\bte\s+(?:lo|la|los|las)?\s*(?:env[ií][eé]?|mand[eé]|gener[eé]|cre[eé]|reenvi[eé])/i,
  /\b(?:ya\s+)?(?:lo|la)\s+(?:hice|gener[eé]|envi[eé]|mand[eé]|reenvi[eé])/i,
  /\b(?:cre[eé]|gener[eé]|hice)\s+(?:el|la|tu|un|una)\s+(?:qr|imagen|sticker|audio|voz|encuesta|postal|traducci[oó]n)\b/i,
  /\b(?:ya\s+)?vot[eé](?:\s|$)/i,
  /\b(?:listo|hecho)[,:]?\s+(?:ya\s+)?(?:est[aá]|qued[oó])/i,
]

export function claimsActionDone(text) {
  const value = String(text || '')
  return CLAIM_PATTERNS.some((pattern) => pattern.test(value))
}

// Devuelve la herramienta que hay que forzar cuando el modelo dijo que hizo algo
// sin llamarla. null = no hace falta reintentar.
export function needsActionRetry({ question, answer, usedTools = false, toolNames = [] } = {}) {
  if (usedTools) return null
  if (!requestsAction(question)) return null
  if (!claimsActionDone(answer)) return null
  return inferRequestedTool(question, toolNames)
}
