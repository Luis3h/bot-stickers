import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import sharp from 'sharp'
import { detectStickerRegion } from '../utils/stickerregion.js'

function svg(width, height, body) {
  return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`
}

async function png(body) {
  return sharp(Buffer.from(body)).png().toBuffer()
}

// Captura de app con fondo oscuro uniforme: barra de estado, tarjeta con la
// imagen, botones y barra inferior.
function darkScreenshot() {
  return svg(
    720,
    1280,
    `
    <rect width="720" height="1280" fill="#101014"/>
    <text x="40" y="42" font-family="Arial" font-size="24" fill="#8a8a92">9:41</text>
    <text x="620" y="42" font-family="Arial" font-size="24" fill="#8a8a92">100%</text>
    <rect x="90" y="320" width="540" height="520" rx="28" fill="#1c1c22" stroke="#2e2e36" stroke-width="3"/>
    <rect x="140" y="360" width="440" height="330" rx="18" fill="#f4d03f"/>
    <ellipse cx="360" cy="480" rx="150" ry="110" fill="#e74c3c"/>
    <circle cx="300" cy="450" r="28" fill="#fff"/>
    <circle cx="420" cy="450" r="28" fill="#fff"/>
    <circle cx="300" cy="450" r="13" fill="#111"/>
    <circle cx="420" cy="450" r="13" fill="#111"/>
    <path d="M290 540 Q360 610 430 540" stroke="#111" stroke-width="16" fill="none" stroke-linecap="round"/>
    <text x="360" y="650" text-anchor="middle" font-family="Arial Black" font-size="40" fill="#fff">Que hay pa Robar</text>
    <rect x="170" y="720" width="180" height="66" rx="33" fill="#2a2a33"/>
    <rect x="370" y="720" width="180" height="66" rx="33" fill="#2a2a33"/>
    <text x="260" y="762" text-anchor="middle" font-family="Arial" font-size="26" fill="#ddd">Compartir</text>
    <text x="460" y="762" text-anchor="middle" font-family="Arial" font-size="26" fill="#ddd">Guardar</text>
    <rect x="0" y="1180" width="720" height="100" fill="#0b0b0e"/>
    <circle cx="140" cy="1230" r="18" fill="#555"/>
    <circle cx="360" cy="1230" r="18" fill="#555"/>
    <circle cx="580" cy="1230" r="18" fill="#555"/>
  `,
  )
}

function lightScreenshot() {
  return svg(
    720,
    1280,
    `
    <rect width="720" height="1280" fill="#f5f5f7"/>
    <text x="40" y="42" font-family="Arial" font-size="24" fill="#333">9:41</text>
    <rect x="90" y="300" width="540" height="500" rx="28" fill="#fff" stroke="#ddd" stroke-width="3"/>
    <rect x="140" y="340" width="440" height="320" rx="18" fill="#7bc96f"/>
    <circle cx="360" cy="470" r="90" fill="#fff"/>
    <path d="M300 520 Q360 570 420 520" stroke="#333" stroke-width="18" fill="none" stroke-linecap="round"/>
    <text x="360" y="630" text-anchor="middle" font-family="Arial Black" font-size="40" fill="#222">Mira esto</text>
    <rect x="170" y="700" width="180" height="66" rx="33" fill="#eee"/>
    <rect x="370" y="700" width="180" height="66" rx="33" fill="#eee"/>
    <text x="260" y="742" text-anchor="middle" font-family="Arial" font-size="26" fill="#333">Compartir</text>
    <text x="460" y="742" text-anchor="middle" font-family="Arial" font-size="26" fill="#333">Guardar</text>
  `,
  )
}

function stickerSvg(withBackground) {
  return svg(
    512,
    512,
    `
    ${withBackground ? '<rect width="512" height="512" fill="#ffffff"/>' : ''}
    <rect x="80" y="80" width="352" height="352" rx="40" fill="#ff6b6b"/>
    <circle cx="256" cy="230" r="90" fill="#ffe66d"/>
    <path d="M180 360 Q256 430 332 360" stroke="#333" stroke-width="22" fill="none" stroke-linecap="round"/>
  `,
  )
}

function ambiguousScreenshot() {
  return svg(
    720,
    1280,
    `
    <rect width="720" height="1280" fill="#101014"/>
    <rect x="80" y="260" width="560" height="300" rx="24" fill="#1c1c22" stroke="#333" stroke-width="3"/>
    <rect x="140" y="300" width="440" height="220" rx="12" fill="#e67e22"/>
    <rect x="80" y="660" width="560" height="300" rx="24" fill="#1c1c22" stroke="#333" stroke-width="3"/>
    <rect x="140" y="700" width="440" height="220" rx="12" fill="#3498db"/>
  `,
  )
}

// Verifica que ningun borde del recorte sea del color de fondo detectado y que
// la linea de texto del sticker quede completa (sin tocar los bordes).
async function assertCleanCrop(result, { minTextSpan = 200 } = {}) {
  const { region } = result
  const { data, info } = await sharp(result.buffer).raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const [bgR, bgG, bgB] = region.background

  const pixelAt = (x, y) => {
    const offset = (y * width + x) * channels
    return [data[offset], data[offset + 1], data[offset + 2]]
  }
  const sameAsBackground = (x, y) => {
    const [r, g, b] = pixelAt(x, y)
    return Math.max(Math.abs(r - bgR), Math.abs(g - bgG), Math.abs(b - bgB)) <= 20
  }

  for (let x = 0; x < width; x += 1) {
    assert.equal(sameAsBackground(x, 0), false, `borde superior en x=${x}`)
    assert.equal(sameAsBackground(x, height - 1), false, `borde inferior en x=${x}`)
  }
  for (let y = 0; y < height; y += 1) {
    assert.equal(sameAsBackground(0, y), false, `borde izquierdo en y=${y}`)
    assert.equal(sameAsBackground(width - 1, y), false, `borde derecho en y=${y}`)
  }

  let textTop = height
  let textBottom = -1
  let textLeft = width
  let textRight = -1
  for (let y = Math.floor(height / 2); y < height; y += 1) {
    let dark = 0
    let minX = width
    let maxX = -1
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixelAt(x, y)
      if (0.299 * r + 0.587 * g + 0.114 * b >= 90) continue
      dark += 1
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
    // La linea de texto es ancha; los detalles oscuros de la foto, no.
    if (dark < 40 || maxX - minX < 150) continue
    textTop = Math.min(textTop, y)
    textBottom = Math.max(textBottom, y)
    textLeft = Math.min(textLeft, minX)
    textRight = Math.max(textRight, maxX)
  }

  assert.ok(textBottom > textTop, 'debe encontrar el texto del sticker')
  assert.ok(
    textRight - textLeft > minTextSpan,
    'debe ser la linea de texto, no un detalle de la foto',
  )
  assert.ok(textTop >= 3, 'espacio arriba del texto')
  assert.ok(height - 1 - textBottom >= 3, 'espacio abajo del texto')
  assert.ok(textLeft >= 3, 'espacio a la izquierda del texto')
  assert.ok(width - 1 - textRight >= 3, 'espacio a la derecha del texto')
}

test('captura real de TikTok: recorta la tarjeta sin borde del panel y conserva el texto', async () => {
  const image = fs.readFileSync(new URL('./fixtures/tiktok-dialog.jpeg', import.meta.url))
  const result = await detectStickerRegion(image)

  assert.ok(result, 'la captura real debe detectar la tarjeta')
  const { region } = result

  // La tarjeta blanca esta centrada, debajo del video y no es la captura entera.
  const centerX = region.content.left + region.content.width / 2
  assert.ok(Math.abs(centerX - 360) <= 20)
  assert.ok(region.content.top > 900)
  assert.ok(region.content.width >= 250 && region.content.width <= 380)
  assert.ok(region.content.height >= 220 && region.content.height <= 360)
  assert.ok(region.confidence >= 0.6)
  assert.ok(region.top + region.height < 1450, 'no debe tragarse los botones de abajo')

  await assertCleanCrop(result)
})

test('segunda captura real: detecta la tarjeta dentro del dialogo y no el video', async () => {
  const image = fs.readFileSync(
    new URL('./fixtures/tiktok-dialog-skeletons.jpeg', import.meta.url),
  )
  const result = await detectStickerRegion(image)

  assert.ok(result, 'la captura real debe detectar la tarjeta')
  const { region } = result

  // El fondo del borde es negro (video), pero el sticker vive en el dialogo gris:
  // se elige la region anidada, no el video de arriba.
  assert.equal(region.mode, 'panel')
  assert.ok(region.top > 900, 'no debe ser el video de arriba')
  assert.ok(Math.abs(region.left + region.width / 2 - 360) <= 20)
  assert.ok(region.width >= 250 && region.width <= 380)
  assert.ok(region.height >= 250 && region.height <= 380)
  assert.ok(region.confidence >= 0.6)
  assert.ok(region.top + region.height < 1450, 'no debe tragarse los botones de abajo')

  await assertCleanCrop(result)
})

test('captura de UI oscura: detecta la tarjeta de la imagen y la recorta', async () => {
  const image = await png(darkScreenshot())
  const result = await detectStickerRegion(image)

  assert.ok(result, 'debe detectar una region')
  assert.ok(result.region.confidence >= 0.6)
  assert.ok(result.region.width < 720 * 0.8, 'no debe devolver la captura entera')
  assert.ok(result.region.height < 1280 * 0.8)
  // La tarjeta esta centrada horizontalmente y en la mitad superior.
  const centerX = result.region.left + result.region.width / 2
  assert.ok(Math.abs(centerX - 360) < 720 * 0.15)
  assert.ok(result.buffer.length > 0)
})

test('captura de UI clara: tambien detecta la imagen', async () => {
  const image = await png(lightScreenshot())
  const result = await detectStickerRegion(image)

  assert.ok(result)
  assert.ok(result.region.confidence >= 0.6)
})

test('foto normal: no se recorta', async () => {
  const width = 720
  const height = 720
  const raw = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 3
      raw[i] = Math.round(120 + 100 * Math.sin(x / 37) * Math.cos(y / 53))
      raw[i + 1] = Math.round(110 + 90 * Math.sin((x + y) / 41))
      raw[i + 2] = Math.round(100 + 80 * Math.cos(x / 29) * Math.sin(y / 31))
    }
  }
  const photo = await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg().toBuffer()

  assert.equal(await detectStickerRegion(photo), null)
})

test('sticker con transparencia: no se recorta', async () => {
  const sticker = await png(stickerSvg(false))
  assert.equal(await detectStickerRegion(sticker), null)
})

test('sticker opaco sobre fondo blanco: no se recorta', async () => {
  const sticker = await sharp(Buffer.from(stickerSvg(true))).jpeg().toBuffer()
  assert.equal(await detectStickerRegion(sticker), null)
})

test('captura con dos regiones parecidas: no se recorta', async () => {
  const image = await png(ambiguousScreenshot())
  assert.equal(await detectStickerRegion(image), null)
})

test('captura sin una imagen clara (solo texto y botones): no se recorta', async () => {
  const image = await png(
    svg(
      720,
      1280,
      `
      <rect width="720" height="1280" fill="#101014"/>
      <text x="60" y="200" font-family="Arial" font-size="42" fill="#eee">Ajustes</text>
      <text x="60" y="300" font-family="Arial" font-size="28" fill="#aaa">Cuenta y seguridad</text>
      <text x="60" y="380" font-family="Arial" font-size="28" fill="#aaa">Privacidad</text>
      <text x="60" y="460" font-family="Arial" font-size="28" fill="#aaa">Notificaciones</text>
      <rect x="60" y="560" width="600" height="80" rx="16" fill="#222"/>
      <text x="100" y="610" font-family="Arial" font-size="28" fill="#eee">Guardar cambios</text>
    `,
    ),
  )

  assert.equal(await detectStickerRegion(image), null)
})
