import fs from 'node:fs'
import sharp from 'sharp'

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('es', { granularity: 'grapheme' })
  : null

export const EXTENDED_PICTOGRAPHIC = /\p{Extended_Pictographic}/u

export function graphemes(value) {
  const text = String(value || '')
  if (!text) return []
  if (!segmenter) return [...text]
  return [...segmenter.segment(text)].map((part) => part.segment)
}

export function isEmojiCluster(value) {
  const cluster = String(value || '')
  if (!cluster) return false
  if (cluster.includes('\u20e3')) return true
  if (/\p{Regional_Indicator}/u.test(cluster)) return true
  if (EXTENDED_PICTOGRAPHIC.test(cluster)) return true
  if (cluster.includes('\ufe0f') && /\p{Emoji}/u.test(cluster)) return true
  return false
}

export function extractEmojis(value) {
  return graphemes(value).filter(isEmojiCluster)
}

function xmlEscape(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const EMOJI_SIZE = 128
const EMOJI_DPI = 600
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 }
const TWEMOJI_BASE = 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72'
const TWEMOJI_TIMEOUT_MS = 4000
const TWEMOJI_RENDER_SIZE = 256
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const twemojiCache = new Map()

// Twemoji nombra sus archivos con los codepoints en hex, separados por guiones
// y sin selectores de variación (FE0F/FE0E).
function twemojiCandidates(cluster) {
  const all = [...String(cluster || '')].map((char) => char.codePointAt(0).toString(16))
  const withoutVariation = all.filter((code) => code !== 'fe0f' && code !== 'fe0e')

  return [...new Set([withoutVariation.join('-'), all.join('-')])].filter(Boolean)
}

export function twemojiCodePoint(cluster) {
  return twemojiCandidates(cluster)[0] || ''
}

async function renderTwemoji(
  cluster,
  {
    fetchImpl = globalThis.fetch,
    twemojiBase = TWEMOJI_BASE,
    timeoutMs = TWEMOJI_TIMEOUT_MS,
  } = {},
) {
  const codes = twemojiCandidates(cluster)
  if (!codes.length || typeof fetchImpl !== 'function') return null

  for (const code of codes) {
    if (twemojiCache.has(code)) return twemojiCache.get(code)
  }

  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : null

  for (const code of codes) {
    const response = await fetchImpl(`${twemojiBase}/${code}.png`, signal ? { signal } : {})
    if (!response?.ok) continue

    const raw = Buffer.from(await response.arrayBuffer())
    if (!raw.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) continue

    const png = await sharp(raw)
      .resize(TWEMOJI_RENDER_SIZE, TWEMOJI_RENDER_SIZE, {
        fit: 'contain',
        background: TRANSPARENT,
      })
      .png()
      .toBuffer()

    twemojiCache.set(code, png)
    return png
  }

  return null
}

// La entrada de texto de sharp usa Pango, que sí respeta las tablas de color de
// las fuentes de emojis del sistema. El render por SVG salía monocromo.
async function renderEmojiColor(cluster, { font = 'Segoe UI Emoji', fontFile = '' } = {}) {
  const input = {
    text: cluster,
    font: font || 'Segoe UI Emoji',
    rgba: true,
    dpi: EMOJI_DPI,
  }

  if (fontFile && fs.existsSync(fontFile)) input.fontfile = fontFile

  return sharp({ text: input })
    .trim()
    .resize(EMOJI_SIZE, EMOJI_SIZE, { fit: 'contain', background: TRANSPARENT })
    .png()
    .toBuffer()
}

async function renderEmojiFallback(cluster, { font = 'Segoe UI Emoji', fontFile = '' } = {}) {
  let embeddedFont = ''
  let family = font || 'Segoe UI Emoji'

  if (fontFile && fs.existsSync(fontFile)) {
    try {
      const encoded = fs.readFileSync(fontFile).toString('base64')
      embeddedFont = `<style>@font-face{font-family:'PixelBotEmoji';src:url(data:font/ttf;base64,${encoded});}</style>`
      family = 'PixelBotEmoji'
    } catch {
      embeddedFont = ''
    }
  }

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">',
    embeddedFont,
    `<text x="64" y="64" dominant-baseline="central" text-anchor="middle" font-family="${xmlEscape(family)}" font-size="96">${xmlEscape(cluster)}</text>`,
    '</svg>',
  ].join('')

  return sharp(Buffer.from(svg)).png().toBuffer()
}

async function renderEmoji(cluster, options = {}) {
  try {
    const twemoji = await renderTwemoji(cluster, options)
    if (twemoji) return twemoji
  } catch {
    // Sin red o CDN caído: seguimos con la fuente de emojis del sistema.
  }

  try {
    return await renderEmojiColor(cluster, options)
  } catch {
    return renderEmojiFallback(cluster, options)
  }
}

export async function renderEmojis(clusters, options = {}) {
  const unique = [...new Set((clusters || []).filter(isEmojiCluster))]
  const rendered = new Map()

  await Promise.all(
    unique.map(async (cluster) => {
      try {
        rendered.set(cluster, await renderEmoji(cluster, options))
      } catch {
        // Los emojis que no puede renderizar el sistema se filtran sin romper el sticker.
      }
    }),
  )

  return rendered
}

export function filterRenderable(paragraphs, emojiMap) {
  const available = emojiMap || new Map()
  const dropped = []
  const output = []

  for (const paragraph of paragraphs || []) {
    let renderedParagraph = ''

    for (const cluster of graphemes(paragraph)) {
      if (!isEmojiCluster(cluster)) {
        renderedParagraph += cluster
        continue
      }

      if (available.has(cluster)) renderedParagraph += cluster
      else dropped.push(cluster)
    }

    output.push(renderedParagraph.replace(/ {2,}/g, ' ').trim())
  }

  return { paragraphs: output, dropped }
}
