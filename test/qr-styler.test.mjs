import { test } from 'node:test'
import assert from 'node:assert/strict'
import QRCode from 'qrcode'
import sharp from 'sharp'
import {
  CANVAS_SIZE,
  CLASSIC_MATRIX_RATIO,
  ERROR_CORRECTION_LEVEL,
  FULL_BLEED_STYLES,
  INSTAGRAM_GRADIENT,
  LIQUID_DOT_RADIUS,
  LIQUID_STROKE_RATIO,
  LOGO_AREA_RATIO,
  MIN_MATRIX_AREA_RATIO,
  MODULE_FILL_RATIO,
  PLATFORM_PALETTES,
  QR_AREA_SIZE,
  QUIET_ZONE,
  buildQrSvg,
  createQrMatrix,
  detectPlatform,
  logoBoxSize,
  matrixAreaRatio,
  paletteFor,
  parseQrArgs,
  qrBoxSizeFor,
  renderQr,
  titleFor,
} from '../utils/qr-styler.js'

const NEW_STYLES = ['hexagono', 'visor', 'cyber', 'oro', 'punteado', 'mancha', 'sombra', 'tech', 'bicolor']
const LEGACY_STYLES = ['ig', 'neon', 'circular', 'liquid', 'degradado', 'foto', 'azul', 'verde', 'badge', 'memphis', '3d', 'app', 'mosaic']

test('parseQrArgs: los flags valen antes, en medio o después del texto', () => {
  const before = parseQrArgs('--ig hola mundo')
  assert.equal(before.text, 'hola mundo')
  assert.equal(before.style, 'ig')
  assert.equal(before.explicitStyle, true)

  const middle = parseQrArgs('hola --liquid mundo')
  assert.equal(middle.text, 'hola mundo')
  assert.equal(middle.style, 'liquid')

  const after = parseQrArgs('hola mundo --degradado')
  assert.equal(after.text, 'hola mundo')
  assert.equal(after.style, 'degradado')
})

test('parseQrArgs: estilos sin guiones al inicio o al final', () => {
  const start = parseQrArgs('circular hola')
  assert.equal(start.text, 'hola')
  assert.equal(start.style, 'circular')
  assert.equal(start.explicitStyle, true)

  const end = parseQrArgs('hola circular')
  assert.equal(end.text, 'hola')
  assert.equal(end.style, 'circular')

  const url = parseQrArgs('ig https://www.instagram.com/p/abc')
  assert.equal(url.text, 'https://www.instagram.com/p/abc')
  assert.equal(url.style, 'ig')
  assert.equal(url.platform, 'instagram')
  assert.equal(url.title, 'instagram.com')

  const sticker = parseQrArgs('sticker hola')
  assert.equal(sticker.sticker, true)
  assert.equal(sticker.text, 'hola')
})

test('parseQrArgs: alias de los estilos nuevos con y sin --', () => {
  assert.equal(parseQrArgs('badge https://ejemplo.com').style, 'badge')
  assert.equal(parseQrArgs('hola scanme').style, 'badge')
  assert.equal(parseQrArgs('neon hola').style, 'neon')
  assert.equal(parseQrArgs('laberinto hola').style, 'neon')
  assert.equal(parseQrArgs('memphis hola').style, 'memphis')
  assert.equal(parseQrArgs('arte hola').style, 'memphis')
  assert.equal(parseQrArgs('3d https://ejemplo.com sticker').style, '3d')
  assert.equal(parseQrArgs('relieve hola').style, '3d')
  assert.equal(parseQrArgs('app hola').style, 'app')
  assert.equal(parseQrArgs('invertido hola').style, 'app')
  assert.equal(parseQrArgs('mosaic hola').style, 'mosaic')
  assert.equal(parseQrArgs('pixel hola').style, 'mosaic')
  assert.equal(parseQrArgs('--3d hola').style, '3d')
  assert.equal(parseQrArgs('--badge hola').style, 'badge')
})

test('parseQrArgs: los nueve estilos nuevos con y sin --', () => {
  const cases = [
    ['hexagono', 'hexagono'],
    ['hexágono', 'hexagono'],
    ['hex', 'hexagono'],
    ['visor', 'visor'],
    ['hud', 'visor'],
    ['cyber', 'cyber'],
    ['glitch', 'cyber'],
    ['oro', 'oro'],
    ['gold', 'oro'],
    ['punteado', 'punteado'],
    ['dots', 'punteado'],
    ['mancha', 'mancha'],
    ['blob', 'mancha'],
    ['sombra', 'sombra'],
    ['shadow', 'sombra'],
    ['tech', 'tech'],
    ['blueprint', 'tech'],
    ['bicolor', 'bicolor'],
    ['duo', 'bicolor'],
  ]

  for (const [keyword, style] of cases) {
    assert.equal(parseQrArgs(`${keyword} hola`).style, style, keyword)
    assert.equal(parseQrArgs(`--${keyword} hola`).style, style, `--${keyword}`)
  }
})

test('parseQrArgs: una palabra clave en medio no se come el texto', () => {
  const parsed = parseQrArgs('hola circular mundo')
  assert.equal(parsed.text, 'hola circular mundo')
  assert.equal(parsed.style, 'classic')
})

test('parseQrArgs: --insta es alias de --ig y el último estilo gana', () => {
  assert.equal(parseQrArgs('--insta hola').style, 'ig')
  assert.equal(parseQrArgs('--liquid hola --circular').style, 'circular')
})

test('parseQrArgs: sticker al inicio, al final o como --sticker', () => {
  const start = parseQrArgs('sticker https://ejemplo.com')
  assert.equal(start.sticker, true)
  assert.equal(start.text, 'https://ejemplo.com')

  const end = parseQrArgs('https://ejemplo.com sticker')
  assert.equal(end.sticker, true)
  assert.equal(end.text, 'https://ejemplo.com')

  const flag = parseQrArgs('--ig hola --sticker')
  assert.equal(flag.sticker, true)
  assert.equal(flag.text, 'hola')
  assert.equal(flag.style, 'ig')
})

test('parseQrArgs: --titulo personaliza la etiqueta', () => {
  const parsed = parseQrArgs('--titulo "MI QR" hola')
  assert.equal(parsed.text, 'hola')
  assert.equal(parsed.title, 'MI QR')
  assert.equal(parsed.explicitTitle, true)

  const automatic = parseQrArgs('hola')
  assert.equal(automatic.title, 'HOLA')
  assert.equal(automatic.explicitTitle, false)
})

test('parseQrArgs: el estilo por defecto es el QR clásico', () => {
  const parsed = parseQrArgs('hola')
  assert.equal(parsed.style, 'classic')
  assert.equal(parsed.explicitStyle, false)
  assert.equal(parsed.platform, null)
})

test('titleFor: dominio, @usuario, texto corto y texto largo', () => {
  assert.equal(titleFor('https://www.instagram.com/p/abc'), 'instagram.com')
  assert.equal(titleFor('https://www.tiktok.com/@pixel/video/1'), '@pixel')
  assert.equal(titleFor('hola'), 'HOLA')
  assert.equal(titleFor('un texto demasiado largo para la etiqueta'), 'ESCANÉAME')
})

test('detectPlatform: Instagram, YouTube, TikTok, Spotify y WhatsApp', () => {
  assert.equal(detectPlatform('https://www.instagram.com/p/abc'), 'instagram')
  assert.equal(detectPlatform('https://youtu.be/abc'), 'youtube')
  assert.equal(detectPlatform('https://www.tiktok.com/@x/video/1'), 'tiktok')
  assert.equal(detectPlatform('https://open.spotify.com/track/abc'), 'spotify')
  assert.equal(detectPlatform('https://wa.me/123456'), 'whatsapp')
  assert.equal(detectPlatform('https://ejemplo.com'), null)
})

test('paletteFor: --ig fuerza Instagram y la URL usa su plataforma', () => {
  assert.deepEqual(paletteFor('ig', { explicitStyle: true }), INSTAGRAM_GRADIENT)
  assert.deepEqual(paletteFor('ig', { platform: 'spotify' }), PLATFORM_PALETTES.spotify)
  assert.deepEqual(paletteFor('ig', { platform: 'tiktok', explicitStyle: true }), INSTAGRAM_GRADIENT)
})

test('createQrMatrix: matriz cuadrada de módulos', () => {
  const matrix = createQrMatrix('hola')
  assert.ok(matrix.size >= 21)
  assert.equal(matrix.data.length, matrix.size * matrix.size)
  assert.ok(matrix.version >= 1)
})

test('createQrMatrix: usa corrección de errores Q', () => {
  assert.equal(ERROR_CORRECTION_LEVEL, 'Q')

  const text = 'https://ejemplo.com/una/ruta/larga'
  const matrix = createQrMatrix(text)
  const expected = QRCode.create(text, { errorCorrectionLevel: 'Q' })

  assert.equal(matrix.size, expected.modules.size)
  assert.equal(matrix.version, expected.version)
})

test('buildQrSvg: ig usa lienzo completo, panel claro y ojos redondeados', () => {
  const svg = buildQrSvg({ text: 'hola', style: 'ig' })

  assert.match(svg, /viewBox="0 0 900 900"/)
  assert.match(svg, /data-scan-style="ig"/)
  assert.match(svg, /data-panel="true"/)
  assert.match(svg, /mask="url\(#marginMask\)"/)
  assert.equal((svg.match(/data-finder="/g) || []).length, 3)
  assert.match(svg, /data-finder="tl" [^>]*rx="6"/)
  assert.match(svg, /data-label="true"/)
  assert.match(svg, /linearGradient/)
})

test('buildQrSvg: sin estilo genera el QR clásico con marco azul noche', () => {
  const svg = buildQrSvg({ text: 'hola' })

  assert.match(svg, /viewBox="0 0 900 900"/)
  assert.match(svg, /data-classic-frame="true"/)
  assert.match(svg, /fill="#EBF0F5"/)
  assert.match(svg, /stroke="#243442"/)
  assert.match(svg, /rx="8"/)
  assert.match(svg, /fill="#FFFFFF"/)
  assert.match(svg, /#243442/)
  assert.doesNotMatch(svg, /data-card/)
  assert.doesNotMatch(svg, /linearGradient|radialGradient/)
  assert.doesNotMatch(svg, /data-label/)
  assert.equal((svg.match(/data-finder="/g) || []).length, 3)
})

test('buildQrSvg: los diseños estilizados solo se activan al pedirlos', () => {
  const classic = buildQrSvg({ text: 'hola' })
  const ig = buildQrSvg({ text: 'hola', style: 'ig' })

  assert.notEqual(classic, ig)
  assert.match(ig, /data-scan-style="ig"/)
  assert.doesNotMatch(classic, /data-scan-style/)
})

test('buildQrSvg: badge conserva esquineros y SCAN ME', () => {
  const svg = buildQrSvg({ text: 'https://ejemplo.com', style: 'badge' })

  assert.match(svg, /#1a237e/)
  assert.match(svg, /data-scan-style="badge"/)
  assert.match(svg, /data-focus="true"/)
  assert.match(svg, />SCAN ME</)
  assert.match(svg, /#00c6ff/)
})

test('buildQrSvg: neon conserva marco doble, brillo y trazos conectados', () => {
  const svg = buildQrSvg({ text: 'hola', style: 'neon' })

  assert.match(svg, /data-scan-style="neon"/)
  assert.match(svg, /id="neonFrameGradient"/)
  assert.match(svg, /feGaussianBlur/)
  assert.match(svg, /#00f2fe/)
  assert.match(svg, /#00f5a0/)
  assert.match(svg, /stroke-linecap="round"/)
})

test('buildQrSvg: memphis con ondas, aros y SCAN HERE', () => {
  const svg = buildQrSvg({ text: 'hola', style: 'memphis' })

  assert.match(svg, />SCAN HERE</)
  assert.match(svg, /#ffd166/)
  assert.match(svg, /#ff6b6b/)
  assert.match(svg, /<circle[^>]+fill="none" stroke="#1a237e"/)
})

test('buildQrSvg: 3d conserva relieve, placa clara y sombra', () => {
  const svg = buildQrSvg({ text: 'hola', style: '3d' })

  assert.match(svg, /data-scan-style="3d"/)
  assert.match(svg, /#e0e5ec/i)
  assert.match(svg, /id="panelShadow"/)
  assert.match(svg, /filter="url\(#panelShadow\)"/)
})

test('buildQrSvg: app conserva degradado vibrante y marco suave', () => {
  const svg = buildQrSvg({ text: 'hola', style: 'app' })

  assert.match(svg, /data-scan-style="app"/)
  assert.match(svg, /id="appGradient"/)
  assert.match(svg, /#6a11cb/i)
  assert.match(svg, /#2575fc/i)
})

test('buildQrSvg: mosaic con micro-rotaciones y ojos circulares', () => {
  const svg = buildQrSvg({ text: 'hola', style: 'mosaic' })

  assert.match(svg, /rotate\(-?\d/)
  assert.match(svg, /data-finder="tl"><circle/)
  assert.match(svg, /#ff6b6b/)
  assert.match(svg, /#4ecdc4/)
})

test('buildQrSvg: cada estilo produce un diseño distinto', () => {
  const styles = ['classic', 'ig', 'circular', 'foto', 'badge', 'neon', 'memphis', '3d', 'app', 'mosaic', 'liquid', 'degradado']
  const outputs = styles.map((style) => buildQrSvg({ text: 'https://ejemplo.com', style }))
  assert.equal(new Set(outputs).size, styles.length)
})

test('buildQrSvg: los nueve estilos nuevos generan escenas distintas', () => {
  const styles = NEW_STYLES
  const outputs = styles.map((style) => buildQrSvg({ text: 'https://ejemplo.com', style }))

  assert.equal(styles.length, 9)
  assert.equal(new Set(outputs).size, styles.length)

  for (const [index, style] of styles.entries()) {
    const svg = outputs[index]
    assert.match(svg, new RegExp(`data-scan-style="${style}"`))
    assert.match(svg, /data-panel="true"/)
    assert.match(svg, /mask="url\(#marginMask\)"/)
    assert.equal((svg.match(/data-finder="/g) || []).length, 3)
  }
})

test('buildQrSvg: los estilos heredados también usan el concepto full-bleed', () => {
  assert.equal(LEGACY_STYLES.length, 13)

  for (const style of LEGACY_STYLES) {
    const svg = buildQrSvg({ text: 'https://ejemplo.com', style })
    assert.match(svg, new RegExp(`data-scan-style="${style}"`), style)
    assert.match(svg, /data-panel="true"/, style)
    assert.match(svg, /mask="url\(#marginMask\)"/, style)
    assert.equal((svg.match(/data-finder="/g) || []).length, 3, style)
    assert.doesNotMatch(svg, /data-card/, style)
  }
})

test('escaneabilidad: la matriz de todos los estilos full-bleed ocupa entre 55% y 65% del área', () => {
  for (const style of FULL_BLEED_STYLES) {
    const ratio = matrixAreaRatio(style, 'https://ejemplo.com')
    assert.ok(ratio >= MIN_MATRIX_AREA_RATIO, `${style}: ${ratio}`)
    assert.ok(ratio <= 0.65, `${style}: ${ratio}`)
  }

  assert.ok(matrixAreaRatio('classic', 'https://ejemplo.com') >= MIN_MATRIX_AREA_RATIO)
})

test('buildQrSvg: el láser de visor y bicolor se recorta alrededor de los ojos', () => {
  for (const style of ['visor', 'bicolor']) {
    const svg = buildQrSvg({ text: 'https://ejemplo.com', style })

    assert.match(svg, /data-laser="true" clip-path="url\(#finderSafeClip\)"/)
    assert.match(svg, /id="finderSafeClip"/)
    assert.match(svg, /clip-rule="evenodd"/)
    // El láser se dibuja antes de los ojos: nunca queda encima de ellos.
    assert.ok(svg.indexOf('data-laser') < svg.indexOf('data-finder="tl"'))
  }

  assert.match(buildQrSvg({ text: 'hola', style: 'visor' }), /data-finder-guard="tl"/)
})

test('el logo nunca supera el 20% del área del QR', () => {
  const area = (logoBoxSize(QR_AREA_SIZE) ** 2) / (QR_AREA_SIZE * QR_AREA_SIZE)
  assert.ok(area <= 0.2)
  assert.equal(LOGO_AREA_RATIO, 0.2)
})

test('proporciones: quiet zone 2.5 y módulos con relleno del 88% al 95%', () => {
  assert.equal(QUIET_ZONE, 2.5)

  for (const ratio of [MODULE_FILL_RATIO, LIQUID_STROKE_RATIO, LIQUID_DOT_RADIUS * 2]) {
    assert.ok(ratio >= 0.88 && ratio <= 0.95)
  }
})

test('proporciones: el QR clásico ocupa ~80% del lienzo', () => {
  const text = 'https://ejemplo.com'
  const matrix = createQrMatrix(text)
  const box = qrBoxSizeFor('classic', text)
  const ratio = ((box * matrix.size) / (matrix.size + QUIET_ZONE * 2)) / CANVAS_SIZE

  assert.equal(CLASSIC_MATRIX_RATIO, 0.8)
  assert.ok(ratio >= 0.78 && ratio <= 0.85)
})

test('proporciones: los estilos full-bleed usan una caja de escaneo grande', () => {
  for (const style of FULL_BLEED_STYLES) {
    assert.ok(qrBoxSizeFor(style, 'https://ejemplo.com') >= 700, style)
  }
})

test('buildQrSvg: liquid conserva tinta gruesa, glow y panel cálido', () => {
  const svg = buildQrSvg({ text: 'https://ejemplo.com', style: 'liquid' })

  assert.match(svg, /data-scan-style="liquid"/)
  assert.match(svg, /id="liquidGlow"/)
  assert.match(svg, /filter="url\(#liquidGlow\)"/)
  assert.match(svg, /#ff512f/i)
  assert.match(svg, /#dd2476/i)
  assert.match(svg, /data-finder="tl" filter="url\(#liquidGlow\)"/)
})

test('buildQrSvg: degradado conserva borde y tres paradas', () => {
  const svg = buildQrSvg({ text: 'https://ejemplo.com', style: 'degradado' })

  assert.match(svg, /data-scan-style="degradado"/)
  assert.match(svg, /id="degradadoBorder"/)
  assert.match(svg, /#ff6a00/i)
  assert.match(svg, /#ee0979/i)
  assert.match(svg, /#6a11cb/i)
  assert.equal((svg.match(/data-finder="/g) || []).length, 3)
  assert.match(svg, /data-finder="tl"><rect[^>]+fill="none"/)
})

test('buildQrSvg: foto usa lienzo completo y panel claro', () => {
  const svg = buildQrSvg({ text: 'https://ejemplo.com', style: 'foto' })

  assert.match(svg, /data-scan-style="foto"/)
  assert.match(svg, /data-panel="true"/)
  assert.doesNotMatch(svg, /data-card/)
})

test('renderQr: PNG de alta resolución 900x900', async () => {
  const png = await renderQr({ text: 'https://ejemplo.com', style: 'degradado' })
  const meta = await sharp(png).metadata()

  assert.equal(meta.format, 'png')
  assert.equal(meta.width, 900)
  assert.equal(meta.height, 900)
})

test('renderQr: logo central y fondo fotográfico mantienen el tamaño', async () => {
  const logo = await sharp({
    create: { width: 80, height: 80, channels: 3, background: '#ff5500' },
  }).png().toBuffer()
  const photo = await sharp({
    create: { width: 120, height: 120, channels: 3, background: '#224466' },
  }).jpeg().toBuffer()

  const withLogo = await renderQr({ text: 'hola', style: 'ig', logoImage: logo })
  const withPhoto = await renderQr({ text: 'hola', style: 'foto', backgroundImage: photo })

  for (const png of [withLogo, withPhoto]) {
    const meta = await sharp(png).metadata()
    assert.equal(meta.width, 900)
    assert.equal(meta.height, 900)
  }
})

test('renderQr: los estilos especiales se convierten a PNG', async () => {
  for (const style of ['classic', 'badge', 'neon', 'memphis', '3d', 'app', 'mosaic', 'liquid']) {
    const png = await renderQr({ text: 'hola', style, outputSize: 360 })
    const meta = await sharp(png).metadata()
    assert.equal(meta.width, 360)
    assert.equal(meta.height, 360)
  }
})

test('renderQr: todos los estilos full-bleed generan buffers PNG válidos', async () => {
  for (const style of FULL_BLEED_STYLES) {
    const png = await renderQr({ text: 'https://ejemplo.com', style, outputSize: 320 })

    assert.ok(Buffer.isBuffer(png), style)
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
      `${style}: firma PNG`,
    )

    const meta = await sharp(png).metadata()
    assert.equal(meta.format, 'png', style)
    assert.equal(meta.width, 320, style)
    assert.equal(meta.height, 320, style)
  }
})
