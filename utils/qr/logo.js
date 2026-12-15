export function platformIcon(platform, size, x, y) {
  const icons = {
    instagram: [
      '<rect x="16" y="16" width="68" height="68" rx="20" fill="none" stroke="#e4405f" stroke-width="7"/>',
      '<circle cx="50" cy="50" r="17" fill="none" stroke="#e4405f" stroke-width="7"/>',
      '<circle cx="72" cy="28" r="5" fill="#e4405f"/>',
    ].join(''),
    youtube: [
      '<rect x="8" y="24" width="84" height="52" rx="16" fill="#ff0033"/>',
      '<path d="M42 38 64 50 42 62Z" fill="#ffffff"/>',
    ].join(''),
    tiktok: [
      '<path d="M62 16c2 10 9 17 20 19v12c-8 0-15-3-20-7v25a20 20 0 1 1-20-20c2 0 4 0 6 1V58a8 8 0 1 0 6 8V16Z" fill="#111111"/>',
    ].join(''),
    spotify: [
      '<circle cx="50" cy="50" r="36" fill="#1db954"/>',
      '<path d="M30 38c14-4 28-2 40 4" stroke="#111111" stroke-width="7" fill="none" stroke-linecap="round"/>',
      '<path d="M33 50c11-3 22-1 32 4" stroke="#111111" stroke-width="6" fill="none" stroke-linecap="round"/>',
      '<path d="M36 61c9-2 17-1 25 3" stroke="#111111" stroke-width="5" fill="none" stroke-linecap="round"/>',
    ].join(''),
    whatsapp: [
      '<path d="M50 10a38 38 0 0 0-33 57l-6 20 21-6a38 38 0 1 0 18-71Z" fill="#25d366"/>',
      '<path d="M37 30c-2 0-4 2-4 5 0 12 15 27 27 27 3 0 5-2 5-4l-1-6-7-3-4 4c-6-3-11-8-14-14l4-4-3-7Z" fill="#ffffff"/>',
    ].join(''),
  }

  const body = icons[platform]
  if (!body) return ''

  return `<g data-platform="${platform}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(size / 100).toFixed(4)})">${body}</g>`
}

function logoMarkup({ cx, cy, size, logoDataUri, platform, gradientId }) {
  const radius = size / 2
  const innerRadius = radius - Math.max(4, size * 0.035)
  const iconSize = size * 0.52
  const stroke = gradientId ? `url(#${gradientId})` : '#111111'
  const parts = []

  parts.push(
    `<circle cx="${cx}" cy="${cy}" r="${radius.toFixed(2)}" fill="#ffffff" stroke="${stroke}" stroke-opacity="0.85" stroke-width="${Math.max(2, size * 0.018).toFixed(2)}"/>`,
  )

  if (logoDataUri) {
    parts.push(
      `<clipPath id="logoClip"><circle cx="${cx}" cy="${cy}" r="${innerRadius.toFixed(2)}"/></clipPath>`,
      `<g clip-path="url(#logoClip)"><image x="${(cx - innerRadius).toFixed(2)}" y="${(cy - innerRadius).toFixed(2)}" width="${(innerRadius * 2).toFixed(2)}" height="${(innerRadius * 2).toFixed(2)}" preserveAspectRatio="xMidYMid slice" href="${logoDataUri}" xlink:href="${logoDataUri}"/></g>`,
    )
  } else if (platform) {
    parts.push(platformIcon(platform, iconSize, cx - iconSize / 2, cy - iconSize / 2))
  }

  return parts.join('')
}
export function logoLayer(ctx, { gradientId = 'labelGradient' } = {}) {
  if (!ctx.hasLogo) return ''
  return logoMarkup({
    cx: ctx.centerX,
    cy: ctx.centerY,
    size: ctx.logoSize,
    logoDataUri: ctx.logoDataUri,
    platform: ctx.platform,
    gradientId,
  })
}
