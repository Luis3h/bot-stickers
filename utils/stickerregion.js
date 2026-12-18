import sharp from 'sharp'

// Deteccion conservadora de la region "sticker" dentro de una captura de
// pantalla. La idea es barata y sin dependencias nativas extra (solo sharp):
// el fondo de una UI suele ser uniforme en los bordes, el sticker es el bloque
// de contenido mas grande y con mas colores, y el resto son textos/botones
// pequenos. Si algo no cuadra se devuelve null y el llamador convierte la
// imagen completa, como siempre.

const MAX_ANALYSIS_SIDE = 480
const BG_TOLERANCE = 20
const CONTENT_TOLERANCE = 26
const MIN_COMPONENT_PIXELS = 12
const MAX_ALPHA_TRANSPARENT = 0.02
const MIN_BG_UNIFORMITY = 0.7
// En una captura con video arriba, el borde no es uniforme: el video y la barra
// de estado no comparten el color del panel. Se acepta un fondo dominante si el
// panel uniforme ocupa una parte grande de la imagen.
const MIN_PANEL_SUPPORT = 0.3
const MIN_PANEL_AREA = 0.15
// Panel/dialogo: bloque grande, mayormente de un color, con textos de UI dentro.
// Si el fondo del borde no lo representa (p. ej. el borde es negro por el video),
// se busca el sticker dentro del panel usando su color como fondo local.
const MIN_PANEL_BOX_AREA = 0.2
const MIN_PANEL_UNIFORM = 0.5
const MIN_RING_SUPPORT = 0.5
const RING_RATIO = 0.05
const MIN_SOLID_COMPONENTS = 5
const MIN_TEXT_COMPONENTS = 2
const MIN_AREA_RATIO = 0.02
const MAX_AREA_RATIO = 0.7
const MIN_SIDE_RATIO = 0.08
const MIN_ASPECT = 0.3
const MAX_ASPECT = 2.5
const MIN_CENTER_SCORE = 0.45
const MIN_COLORS = 12
const MIN_FILL = 0.25
const MAX_SECOND_SCORE_RATIO = 0.8
const MIN_CONFIDENCE = 0.6
// Refinado del borde a resolucion completa: se busca la transicion fondo ->
// contenido y se recorta 2 px hacia adentro. Mejor perder 2 px de tarjeta que
// dejar una linea del panel oscuro.
const EDGE_WINDOW_MIN = 4
const EDGE_WINDOW_MAX = 24
const EDGE_BG_RATIO = 0.5
const EDGE_INSET = 2
const TRIM_THRESHOLD = 12

function clamp01(value) {
  return Math.max(0, Math.min(1, value))
}

function transparencyOf({ data, width, height, channels }) {
  if (channels < 4) return 0

  let transparent = 0
  for (let i = 0; i < width * height; i += 1) {
    if (data[i * channels + 3] < 250) transparent += 1
  }

  return transparent / (width * height)
}

function matchesBackground(sample, bg, tolerance = BG_TOLERANCE) {
  return Math.max(...[0, 1, 2].map((channel) => Math.abs(sample[channel] - bg[channel]))) <= tolerance
}

// Color de fondo a partir del color dominante del anillo exterior (no la
// mediana: con un video arriba la mediana cae en un color que no es el panel) y
// que tanto lo respeta el borde.
function borderBackground({ data, width, height, channels }) {
  const ring = Math.max(2, Math.round(Math.min(width, height) * 0.01))
  const samples = []

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= ring && x < width - ring && y >= ring && y < height - ring) continue
      const offset = (y * width + x) * channels
      samples.push([data[offset], data[offset + 1], data[offset + 2]])
    }
  }

  const buckets = new Map()
  for (const sample of samples) {
    const key =
      ((sample[0] >> 4) << 8) | ((sample[1] >> 4) << 4) | (sample[2] >> 4)
    const group = buckets.get(key)
    if (group) group.push(sample)
    else buckets.set(key, [sample])
  }

  let dominant = null
  for (const group of buckets.values()) {
    if (!dominant || group.length > dominant.length) dominant = group
  }

  const bg = [0, 1, 2].map((channel) =>
    Math.round(
      dominant.reduce((sum, sample) => sum + sample[channel], 0) / dominant.length,
    ),
  )
  const support =
    samples.filter((sample) => matchesBackground(sample, bg)).length / samples.length

  return { bg, support }
}

// Componentes conexos de una mascara. El stack es iterativo para no arriesgar
// la pila con capturas grandes.
function componentsOfMask(mask, width, height) {
  const total = width * height
  const seen = new Uint8Array(total)
  const stack = new Int32Array(total)
  const components = []

  for (let start = 0; start < total; start += 1) {
    if (!mask[start] || seen[start]) continue

    let top = 0
    stack[top++] = start
    seen[start] = 1
    let count = 0
    let minX = width
    let maxX = -1
    let minY = height
    let maxY = -1

    while (top > 0) {
      const index = stack[--top]
      const x = index % width
      const y = (index / width) | 0
      count += 1
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      for (const next of [index - 1, index + 1, index - width, index + width]) {
        if (next < 0 || next >= total || seen[next] || !mask[next]) continue
        if (Math.abs((next % width) - x) > 1) continue
        seen[next] = 1
        stack[top++] = next
      }
    }

    components.push({ minX, maxX, minY, maxY, count })
  }

  return components
}

function contentComponents(image, bg) {
  const { data, width, height, channels } = image
  const total = width * height
  const mask = new Uint8Array(total)

  for (let i = 0; i < total; i += 1) {
    const offset = i * channels
    const diff = Math.max(
      Math.abs(data[offset] - bg[0]),
      Math.abs(data[offset + 1] - bg[1]),
      Math.abs(data[offset + 2] - bg[2]),
    )
    if (diff > CONTENT_TOLERANCE) mask[i] = 1
  }

  return componentsOfMask(mask, width, height)
}

// Parte de la imagen que comparte el color de fondo: en una captura real el
// panel/dialogo es una mancha grande y uniforme; en una foto no.
function largestBackgroundRatio(image, bg) {
  const { data, width, height, channels } = image
  const total = width * height
  const mask = new Uint8Array(total)

  for (let i = 0; i < total; i += 1) {
    const offset = i * channels
    const sample = [data[offset], data[offset + 1], data[offset + 2]]
    if (matchesBackground(sample, bg)) mask[i] = 1
  }

  let largest = 0
  for (const component of componentsOfMask(mask, width, height)) {
    if (component.count > largest) largest = component.count
  }

  return largest / total
}

// Cuanto del anillo alrededor de la caja se parece al fondo del panel. Una
// tarjeta dentro de un dialogo queda rodeada; una region pegada al video no.
function ringSupport(image, bg, box) {
  const { data, width, height, channels } = image
  const boxWidth = box.maxX - box.minX + 1
  const boxHeight = box.maxY - box.minY + 1
  const pad = Math.max(2, Math.round(Math.min(boxWidth, boxHeight) * RING_RATIO))
  const left = Math.max(0, box.minX - pad)
  const right = Math.min(width - 1, box.maxX + pad)
  const top = Math.max(0, box.minY - pad)
  const bottom = Math.min(height - 1, box.maxY + pad)
  let matching = 0
  let total = 0

  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) continue
      const offset = (y * width + x) * channels
      const sample = [data[offset], data[offset + 1], data[offset + 2]]
      if (matchesBackground(sample, bg)) matching += 1
      total += 1
    }
  }

  return total > 0 ? matching / total : 0
}

// Colores distintos (4 bits por canal): una imagen tiene muchos; un texto o un
// boton liso, muy pocos.
function colorCount({ data, width, channels }, box) {
  const buckets = new Set()

  for (let y = box.minY; y <= box.maxY; y += 1) {
    for (let x = box.minX; x <= box.maxX; x += 1) {
      const offset = (y * width + x) * channels
      buckets.add(
        ((data[offset] >> 4) << 8) |
          ((data[offset + 1] >> 4) << 4) |
          (data[offset + 2] >> 4),
      )
    }
  }

  return buckets.size
}

function candidateOf(image, bg, box, total) {
  const width = box.maxX - box.minX + 1
  const height = box.maxY - box.minY + 1
  const areaRatio = (width * height) / total
  const fill = box.count / (width * height)
  const colors = colorCount(image, box)
  const ring = ringSupport(image, bg, box)
  const centerX = (box.minX + box.maxX) / 2 / image.width
  const centerY = (box.minY + box.maxY) / 2 / image.height
  const center = 1 - Math.min(1, Math.hypot(centerX - 0.5, centerY - 0.5) / 0.7071)
  const aspect = width / height
  const richness = clamp01((colors - 8) / 40)
  const score =
    0.25 * clamp01(fill) +
    0.2 * center +
    0.25 * richness +
    0.15 * clamp01(areaRatio / 0.15) +
    0.15 * ring

  return { ...box, width, height, areaRatio, fill, colors, ring, center, aspect, score }
}

function isTextLike(component, image) {
  const width = component.maxX - component.minX + 1
  const height = component.maxY - component.minY + 1
  return width >= image.width * 0.04 && height <= image.height * 0.06 && width / height >= 2
}

function inside(box, candidate) {
  return (
    box.minX >= candidate.minX &&
    box.maxX <= candidate.maxX &&
    box.minY >= candidate.minY &&
    box.maxY <= candidate.maxY
  )
}

// Color dominante dentro de una caja (buckets de 4 bits) y su cobertura.
function dominantColorOf(image, box) {
  const { data, width, channels } = image
  const buckets = new Map()

  for (let y = box.minY; y <= box.maxY; y += 1) {
    for (let x = box.minX; x <= box.maxX; x += 1) {
      const offset = (y * width + x) * channels
      const key =
        ((data[offset] >> 4) << 8) |
        ((data[offset + 1] >> 4) << 4) |
        (data[offset + 2] >> 4)
      const group = buckets.get(key)

      if (group) {
        group.sum[0] += data[offset]
        group.sum[1] += data[offset + 1]
        group.sum[2] += data[offset + 2]
        group.count += 1
      } else {
        buckets.set(key, {
          sum: [data[offset], data[offset + 1], data[offset + 2]],
          count: 1,
        })
      }
    }
  }

  let best = null
  for (const group of buckets.values()) {
    if (!best || group.count > best.count) best = group
  }

  const area = (box.maxX - box.minX + 1) * (box.maxY - box.minY + 1)
  return {
    color: best.sum.map((value) => Math.round(value / best.count)),
    ratio: best.count / area,
  }
}

function cropImage(image, box) {
  const { data, width, channels } = image
  const boxWidth = box.maxX - box.minX + 1
  const boxHeight = box.maxY - box.minY + 1
  const out = Buffer.alloc(boxWidth * boxHeight * channels)

  for (let y = 0; y < boxHeight; y += 1) {
    const from = ((box.minY + y) * width + box.minX) * channels
    data.copy(out, y * boxWidth * channels, from, from + boxWidth * channels)
  }

  return { data: out, width: boxWidth, height: boxHeight, channels }
}

// Bloque grande y mayormente de un color, con varios textos de UI dentro: un
// dialogo/panel. Sirve para re-segmentar su interior con su propio color de
// fondo cuando el borde de la captura no lo representa.
function findPanel(image, solid, bg) {
  const total = image.width * image.height
  const panels = []

  for (const box of solid) {
    const width = box.maxX - box.minX + 1
    const height = box.maxY - box.minY + 1
    const areaRatio = (width * height) / total
    if (areaRatio < MIN_PANEL_BOX_AREA) continue
    if (width / height < 0.2 || width / height > 5) continue

    const { color, ratio } = dominantColorOf(image, box)
    if (ratio < MIN_PANEL_UNIFORM) continue
    if (matchesBackground(color, bg)) continue

    panels.push({ box, color, ratio, areaRatio })
  }

  return panels.sort((a, b) => b.areaRatio - a.areaRatio)[0] || null
}

function analyzeContent(image, bg) {
  return contentComponents(image, bg).filter(
    (component) => component.count >= MIN_COMPONENT_PIXELS,
  )
}

function evaluate(image, bg, support, solid) {
  if (solid.length < MIN_SOLID_COMPONENTS) return null

  const total = image.width * image.height
  const candidates = solid
    .map((box) => candidateOf(image, bg, box, total))
    .filter(
      (candidate) =>
        candidate.areaRatio >= MIN_AREA_RATIO &&
        candidate.areaRatio <= MAX_AREA_RATIO &&
        candidate.width >= image.width * MIN_SIDE_RATIO &&
        candidate.height >= image.height * MIN_SIDE_RATIO &&
        candidate.aspect >= MIN_ASPECT &&
        candidate.aspect <= MAX_ASPECT &&
        candidate.fill >= MIN_FILL &&
        candidate.colors >= MIN_COLORS &&
        candidate.ring >= MIN_RING_SUPPORT &&
        candidate.center >= MIN_CENTER_SCORE &&
        candidate.minX > 0 &&
        candidate.minY > 0 &&
        candidate.maxX < image.width - 1 &&
        candidate.maxY < image.height - 1,
    )
    .sort((a, b) => b.score - a.score)

  if (candidates.length === 0) return null

  const [best, second] = candidates
  // Dos regiones parecidas (p. ej. dos tarjetas): no hay forma segura de elegir.
  if (second && second.score > best.score * MAX_SECOND_SCORE_RATIO) return null

  const textOutside = solid.filter(
    (component) => isTextLike(component, image) && !inside(component, best),
  ).length
  if (textOutside < MIN_TEXT_COMPONENTS) return null

  const dominance = second ? 1 - Math.min(1, second.score / best.score) : 1
  const evidence =
    0.5 * Math.min(1, solid.length / 10) + 0.5 * Math.min(1, textOutside / 4)
  const confidence =
    0.3 * support + 0.3 * dominance + 0.2 * best.center + 0.2 * evidence

  if (confidence < MIN_CONFIDENCE) return null

  return { best, confidence }
}

function columnBackgroundRatio(image, bg, x, top, bottom) {
  if (bottom < top) return 0

  let matching = 0
  for (let y = top; y <= bottom; y += 1) {
    const offset = (y * image.width + x) * image.channels
    const sample = [image.data[offset], image.data[offset + 1], image.data[offset + 2]]
    if (matchesBackground(sample, bg)) matching += 1
  }

  return matching / (bottom - top + 1)
}

function rowBackgroundRatio(image, bg, y, left, right) {
  if (right < left) return 0

  let matching = 0
  for (let x = left; x <= right; x += 1) {
    const offset = (y * image.width + x) * image.channels
    const sample = [image.data[offset], image.data[offset + 1], image.data[offset + 2]]
    if (matchesBackground(sample, bg)) matching += 1
  }

  return matching / (right - left + 1)
}

// La caja viene de la imagen reducida (varios px de error por lado). Aqui se
// camina desde afuera hacia adentro en la imagen original y se corta en el
// primer lado donde el fondo del panel deja de dominar: ese es el borde real.
function refineBox(image, bg, box, window) {
  const left = Math.max(0, box.left)
  const top = Math.max(0, box.top)
  const right = Math.min(image.width - 1, box.left + box.width - 1)
  const bottom = Math.min(image.height - 1, box.top + box.height - 1)

  let refinedLeft = left
  for (let x = Math.max(0, left - window); x <= Math.min(image.width - 1, left + window); x += 1) {
    if (columnBackgroundRatio(image, bg, x, top, bottom) < EDGE_BG_RATIO) {
      refinedLeft = x
      break
    }
  }

  let refinedRight = right
  for (let x = Math.min(image.width - 1, right + window); x >= Math.max(0, right - window); x -= 1) {
    if (columnBackgroundRatio(image, bg, x, top, bottom) < EDGE_BG_RATIO) {
      refinedRight = x
      break
    }
  }

  let refinedTop = top
  for (let y = Math.max(0, top - window); y <= Math.min(image.height - 1, top + window); y += 1) {
    if (rowBackgroundRatio(image, bg, y, left, right) < EDGE_BG_RATIO) {
      refinedTop = y
      break
    }
  }

  let refinedBottom = bottom
  for (let y = Math.min(image.height - 1, bottom + window); y >= Math.max(0, bottom - window); y -= 1) {
    if (rowBackgroundRatio(image, bg, y, left, right) < EDGE_BG_RATIO) {
      refinedBottom = y
      break
    }
  }

  return {
    left: refinedLeft,
    top: refinedTop,
    width: Math.max(1, refinedRight - refinedLeft + 1),
    height: Math.max(1, refinedBottom - refinedTop + 1),
  }
}

export async function detectStickerRegion(image) {
  if (!image || image.length === 0) return null

  // Se normaliza la orientacion EXIF una vez: las coordenadas detectadas se
  // usan luego para recortar exactamente esa misma imagen.
  const normalized = await sharp(image, { failOn: 'none' })
    .rotate()
    .toBuffer({ resolveWithObject: true })
  const sourceWidth = normalized.info.width
  const sourceHeight = normalized.info.height

  if (!(sourceWidth > 0) || !(sourceHeight > 0)) return null

  const analysis = await sharp(normalized.data)
    .resize({
      width: MAX_ANALYSIS_SIDE,
      height: MAX_ANALYSIS_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .raw()
    .toBuffer({ resolveWithObject: true })

  const imageData = {
    data: analysis.data,
    width: analysis.info.width,
    height: analysis.info.height,
    channels: analysis.info.channels,
  }

  // Un sticker normal (PNG/WebP con transparencia) no es una captura de UI.
  if (transparencyOf(imageData) > MAX_ALPHA_TRANSPARENT) return null

  const { bg, support } = borderBackground(imageData)
  if (support < MIN_BG_UNIFORMITY) {
    // Captura con video arriba: el borde mezcla el video con el panel. Se
    // acepta si el panel uniforme sigue siendo una parte grande de la imagen.
    const panelRatio = largestBackgroundRatio(imageData, bg)
    if (!(support >= MIN_PANEL_SUPPORT && panelRatio >= MIN_PANEL_AREA)) return null
  }

  const solid = analyzeContent(imageData, bg)

  // Una captura tiene varios elementos (textos, botones, iconos). Un sticker
  // suelto o una foto con marco solo tienen uno: no se toca nada.
  if (solid.length < MIN_SOLID_COMPONENTS) return null

  const global = evaluate(imageData, bg, support, solid)
  let chosen = global
    ? {
      best: global.best,
      confidence: global.confidence,
      mode: 'normal',
      background: bg,
      offsetX: 0,
      offsetY: 0,
    }
    : null

  // Si hay un dialogo/panel cuyo color no es el del borde (borde negro por el
  // video), se busca el sticker dentro de el con su propio fondo.
  const panel = findPanel(imageData, solid, bg)
  if (panel) {
    const subBox = {
      minX: Math.min(panel.box.maxX - 1, panel.box.minX + 1),
      minY: Math.min(panel.box.maxY - 1, panel.box.minY + 1),
      maxX: Math.max(panel.box.minX + 1, panel.box.maxX - 1),
      maxY: Math.max(panel.box.minY + 1, panel.box.maxY - 1),
    }
    const sub = cropImage(imageData, subBox)
    const subSolid = analyzeContent(sub, panel.color)
    const panelResult = evaluate(sub, panel.color, panel.ratio, subSolid)

    if (panelResult) {
      chosen = {
        best: panelResult.best,
        confidence: panelResult.confidence,
        mode: 'panel',
        // El fondo que rodea al sticker es el del panel, no el del borde.
        background: panel.color,
        offsetX: subBox.minX,
        offsetY: subBox.minY,
      }
    }
  }

  if (!chosen) return null

  const best = chosen.best
  const confidence = chosen.confidence

  // De vuelta a la resolucion original y refinado con la imagen completa: la
  // caja reducida tiene varios px de error por lado.
  const scaleX = sourceWidth / imageData.width
  const scaleY = sourceHeight / imageData.height
  const mapped = {
    left: Math.max(0, Math.floor((best.minX + chosen.offsetX) * scaleX)),
    top: Math.max(0, Math.floor((best.minY + chosen.offsetY) * scaleY)),
    width: 0,
    height: 0,
  }
  mapped.width = Math.min(sourceWidth - mapped.left, Math.ceil(best.width * scaleX))
  mapped.height = Math.min(sourceHeight - mapped.top, Math.ceil(best.height * scaleY))

  const full = await sharp(normalized.data).raw().toBuffer({ resolveWithObject: true })
  const fullImage = {
    data: full.data,
    width: full.info.width,
    height: full.info.height,
    channels: full.info.channels,
  }
  const window = Math.max(
    EDGE_WINDOW_MIN,
    Math.min(EDGE_WINDOW_MAX, Math.round(Math.max(scaleX, scaleY) * 3)),
  )
  const effectiveBg = chosen.background
  const content = refineBox(fullImage, effectiveBg, mapped, window)

  // Recorte ajustado al contenido, 2 px hacia adentro y trim del color de fondo
  // como seguro final: es preferible perder 2 px de tarjeta a dejar una linea
  // del panel oscuro.
  const inset = {
    left: Math.max(0, content.left + EDGE_INSET),
    top: Math.max(0, content.top + EDGE_INSET),
    width: 0,
    height: 0,
  }
  inset.width = Math.min(sourceWidth - inset.left, content.width - EDGE_INSET * 2)
  inset.height = Math.min(sourceHeight - inset.top, content.height - EDGE_INSET * 2)

  if (inset.width <= 0 || inset.height <= 0) return null

  const cropped = await sharp(normalized.data).extract(inset).toBuffer()
  let buffer = cropped
  let trimLeft = 0
  let trimTop = 0
  let trimmedWidth = inset.width
  let trimmedHeight = inset.height

  try {
    const result = await sharp(cropped)
      .trim({
        background: { r: effectiveBg[0], g: effectiveBg[1], b: effectiveBg[2] },
        threshold: TRIM_THRESHOLD,
      })
      .toBuffer({ resolveWithObject: true })

    // El trim solo debe quitar restos; si se come media tarjeta, se descarta.
    if (result.info.width >= inset.width * 0.5 && result.info.height >= inset.height * 0.5) {
      buffer = result.data
      // sharp devuelve el desplazamiento con signo contrario (p. ej. -15 si
      // recorto 15 px de la izquierda).
      trimLeft = -(result.info.trimOffsetLeft || 0)
      trimTop = -(result.info.trimOffsetTop || 0)
      trimmedWidth = result.info.width
      trimmedHeight = result.info.height
    }
  } catch (error) {
    console.log(`[S] no pude recortar el fondo residual: ${error.message}`)
  }

  return {
    buffer,
    region: {
      left: inset.left + trimLeft,
      top: inset.top + trimTop,
      width: trimmedWidth,
      height: trimmedHeight,
      // Caja del contenido ya refinada (antes del inset y del trim).
      content,
      inset: EDGE_INSET,
      mode: chosen.mode,
      background: effectiveBg,
      confidence: Math.round(confidence * 1000) / 1000,
      colors: best.colors,
      areaRatio: Math.round(best.areaRatio * 1000) / 1000,
      ring: Math.round(best.ring * 1000) / 1000,
      source: { width: sourceWidth, height: sourceHeight },
    },
  }
}
