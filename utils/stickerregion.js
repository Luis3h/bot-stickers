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
const MARGIN_RATIO = 0.05

function clamp01(value) {
  return Math.max(0, Math.min(1, value))
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function transparencyOf({ data, width, height, channels }) {
  if (channels < 4) return 0

  let transparent = 0
  for (let i = 0; i < width * height; i += 1) {
    if (data[i * channels + 3] < 250) transparent += 1
  }

  return transparent / (width * height)
}

// Color de fondo a partir del anillo exterior y que tanto lo respeta. Una foto
// normal no tiene un borde de color uniforme: se descarta ahi mismo.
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

  const bg = [0, 1, 2].map((channel) => median(samples.map((sample) => sample[channel])))
  let uniform = 0

  for (const sample of samples) {
    const diff = Math.max(...[0, 1, 2].map((channel) => Math.abs(sample[channel] - bg[channel])))
    if (diff <= BG_TOLERANCE) uniform += 1
  }

  return { bg, uniformity: uniform / samples.length }
}

// Componentes conexos de lo que no es fondo. El stack es iterativo para no
// arriesgar la pila con capturas grandes.
function contentComponents({ data, width, height, channels }, bg) {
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

function candidateOf(image, box, total) {
  const width = box.maxX - box.minX + 1
  const height = box.maxY - box.minY + 1
  const areaRatio = (width * height) / total
  const fill = box.count / (width * height)
  const colors = colorCount(image, box)
  const centerX = (box.minX + box.maxX) / 2 / image.width
  const centerY = (box.minY + box.maxY) / 2 / image.height
  const center = 1 - Math.min(1, Math.hypot(centerX - 0.5, centerY - 0.5) / 0.7071)
  const aspect = width / height
  const richness = clamp01((colors - 8) / 40)
  const score =
    0.3 * clamp01(fill) +
    0.25 * center +
    0.25 * richness +
    0.2 * clamp01(areaRatio / 0.15)

  return { ...box, width, height, areaRatio, fill, colors, center, aspect, score }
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

  const { bg, uniformity } = borderBackground(imageData)
  if (uniformity < MIN_BG_UNIFORMITY) return null

  const total = imageData.width * imageData.height
  const components = contentComponents(imageData, bg)
  const solid = components.filter((component) => component.count >= MIN_COMPONENT_PIXELS)

  // Una captura tiene varios elementos (textos, botones, iconos). Un sticker
  // suelto o una foto con marco solo tienen uno: no se toca nada.
  if (solid.length < MIN_SOLID_COMPONENTS) return null

  const candidates = solid
    .map((box) => candidateOf(imageData, box, total))
    .filter(
      (candidate) =>
        candidate.areaRatio >= MIN_AREA_RATIO &&
        candidate.areaRatio <= MAX_AREA_RATIO &&
        candidate.width >= imageData.width * MIN_SIDE_RATIO &&
        candidate.height >= imageData.height * MIN_SIDE_RATIO &&
        candidate.aspect >= MIN_ASPECT &&
        candidate.aspect <= MAX_ASPECT &&
        candidate.fill >= MIN_FILL &&
        candidate.colors >= MIN_COLORS &&
        candidate.center >= MIN_CENTER_SCORE &&
        candidate.minX > 0 &&
        candidate.minY > 0 &&
        candidate.maxX < imageData.width - 1 &&
        candidate.maxY < imageData.height - 1,
    )
    .sort((a, b) => b.score - a.score)

  if (candidates.length === 0) return null

  const [best, second] = candidates
  // Dos regiones parecidas (p. ej. dos tarjetas): no hay forma segura de elegir.
  if (second && second.score > best.score * MAX_SECOND_SCORE_RATIO) return null

  const textOutside = solid
    .filter((component) => isTextLike(component, imageData) && !inside(component, best))
    .length
  if (textOutside < MIN_TEXT_COMPONENTS) return null

  const dominance = second ? 1 - Math.min(1, second.score / best.score) : 1
  const evidence =
    0.5 * Math.min(1, solid.length / 10) + 0.5 * Math.min(1, textOutside / 4)
  const confidence =
    0.3 * uniformity + 0.3 * dominance + 0.2 * best.center + 0.2 * evidence

  if (confidence < MIN_CONFIDENCE) return null

  // De vuelta a la resolucion original, con margen para no cortar el borde del
  // sticker (sombras, antialias).
  const scaleX = sourceWidth / imageData.width
  const scaleY = sourceHeight / imageData.height
  const rawLeft = best.minX * scaleX
  const rawTop = best.minY * scaleY
  const rawWidth = best.width * scaleX
  const rawHeight = best.height * scaleY
  const margin = Math.max(6, Math.round(Math.max(rawWidth, rawHeight) * MARGIN_RATIO))
  const left = Math.max(0, Math.round(rawLeft) - margin)
  const top = Math.max(0, Math.round(rawTop) - margin)
  const width = Math.min(sourceWidth - left, Math.round(rawWidth) + margin * 2)
  const height = Math.min(sourceHeight - top, Math.round(rawHeight) + margin * 2)

  if (width <= 0 || height <= 0) return null

  const buffer = await sharp(normalized.data)
    .extract({ left, top, width, height })
    .toBuffer()

  return {
    buffer,
    region: {
      left,
      top,
      width,
      height,
      confidence: Math.round(confidence * 1000) / 1000,
      colors: best.colors,
      areaRatio: Math.round(best.areaRatio * 1000) / 1000,
      source: { width: sourceWidth, height: sourceHeight },
    },
  }
}
