import sharp from 'sharp'
import { CANVAS_SIZE, QR_SIZE } from './constants.js'
import { buildContext } from './context.js'
import { classicQrCard, fullBleedCard, scanDefs } from './card.js'

export function buildQrSvg({
  text,
  style = 'classic',
  platform = null,
  explicitStyle = false,
  logoSpace = false,
  logoDataUri = null,
  backgroundDataUri = null,
  title = null,
  width = QR_SIZE,
} = {}) {
  const ctx = buildContext({
    text,
    style,
    platform,
    logoSpace,
    logoDataUri,
    backgroundDataUri,
    title,
  })

  const body = style === 'classic' ? classicQrCard(ctx) : fullBleedCard(ctx)
  const defs = style === 'classic' ? [] : scanDefs(ctx)
  const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${width}" viewBox="0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}" shape-rendering="geometricPrecision">${defsMarkup}${body}</svg>`
}

export async function renderQr({
  text,
  style = 'classic',
  platform = null,
  explicitStyle = false,
  logoImage = null,
  backgroundImage = null,
  title = null,
  outputSize = QR_SIZE,
} = {}) {
  const size = Number(outputSize) || QR_SIZE
  let logoDataUri = null
  let backgroundDataUri = null

  if (logoImage) {
    const prepared = await sharp(logoImage)
      .rotate()
      .resize(512, 512, { fit: 'cover' })
      .png()
      .toBuffer()
    logoDataUri = `data:image/png;base64,${prepared.toString('base64')}`
  }

  if (backgroundImage) {
    const prepared = await sharp(backgroundImage)
      .rotate()
      .resize(size, size, { fit: 'cover' })
      .jpeg({ quality: 82 })
      .toBuffer()
    backgroundDataUri = `data:image/jpeg;base64,${prepared.toString('base64')}`
  }

  const svg = buildQrSvg({
    text,
    style,
    platform,
    explicitStyle,
    logoSpace: Boolean(logoDataUri || (platform && style !== 'classic')),
    logoDataUri,
    backgroundDataUri,
    title,
    width: size,
  })

  return sharp(Buffer.from(svg)).png().toBuffer()
}
