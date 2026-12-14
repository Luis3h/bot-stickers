import fs from 'node:fs'
import sharp from 'sharp'

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('es', { granularity: 'grapheme' })
  : null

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
  if (/\p{Extended_Pictographic}/u.test(cluster)) return true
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

async function renderEmoji(cluster, { font = 'Segoe UI Emoji', fontFile = '' } = {}) {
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
