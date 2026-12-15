import { BICOLOR_A, BICOLOR_B, CANVAS_SIZE } from './constants.js'
import { seededRandom } from './svg.js'
import { circularDecorations, laserMarkup, scanPanel } from './scan.js'

function memphisBackground(seed) {
  const random = seededRandom(seed)
  const parts = []

  parts.push(`<path d="M0 130 C150 30 280 220 450 130 S740 20 900 140 V0 H0 Z" fill="#ffd166" opacity="0.9"/>`)
  parts.push(`<path d="M0 230 C180 130 300 310 480 220 S760 110 900 250" fill="none" stroke="#ff6b6b" stroke-width="26" stroke-linecap="round"/>`)
  parts.push(`<path d="M0 760 C160 680 280 840 460 760 S740 660 900 780 V900 H0 Z" fill="#ff6b6b" opacity="0.9"/>`)
  parts.push(`<path d="M0 690 C180 630 300 770 480 700 S760 610 900 710" fill="none" stroke="#1a237e" stroke-width="18" stroke-linecap="round"/>`)
  parts.push(`<circle cx="92" cy="336" r="58" fill="none" stroke="#1a237e" stroke-width="14"/>`)
  parts.push(`<circle cx="812" cy="386" r="78" fill="none" stroke="#ffd166" stroke-width="18"/>`)
  parts.push(`<circle cx="122" cy="724" r="46" fill="#ffd166"/>`)
  parts.push(`<circle cx="792" cy="716" r="54" fill="none" stroke="#1a237e" stroke-width="12"/>`)
  parts.push(`<path d="M760 190 q26 -34 52 0 q26 34 52 0" fill="none" stroke="#1a237e" stroke-width="8" stroke-linecap="round"/>`)

  for (let index = 0; index < 18; index += 1) {
    const x = (40 + random() * 820).toFixed(1)
    const y = (40 + random() * 820).toFixed(1)
    const radius = (3 + random() * 6).toFixed(1)
    const colors = ['#1a237e', '#ff6b6b', '#ffd166']
    const color = colors[Math.floor(random() * colors.length)]
    parts.push(`<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" opacity="0.7"/>`)
  }

  return parts.join('')
}

function focusBrackets({ x, y, size, length = 46, width = 10 }) {
  const right = x + size
  const bottom = y + size
  const paths = [
    `M${x} ${y + length} V${y} H${x + length}`,
    `M${right - length} ${y} H${right} V${y + length}`,
    `M${x} ${bottom - length} V${bottom} H${x + length}`,
    `M${right - length} ${bottom} H${right} V${bottom - length}`,
  ]

  return `<g data-focus="true" fill="none" stroke="url(#badgeAccent)" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`
}
function hexagonPoints(cx, cy, radius) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 3) * index - Math.PI / 2
    return `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`
  }).join(' ')
}
function hexagonoScene(ctx) {
  const parts = [
    `<polygon points="${hexagonPoints(450, 450, 468)}" fill="none" stroke="#E7C98B" stroke-width="4" opacity="0.9"/>`,
    `<polygon points="${hexagonPoints(450, 450, 430)}" fill="none" stroke="#F3D9A4" stroke-width="14" opacity="0.7"/>`,
  ]

  for (let row = -1; row < 19; row += 1) {
    for (let col = -1; col < 19; col += 1) {
      const radius = 26
      const cx = col * radius * 1.74 + (row % 2 ? radius * 0.87 : 0)
      const cy = row * radius * 1.5
      if (cx < -40 || cx > 940 || cy < -40 || cy > 940) continue
      parts.push(`<polygon points="${hexagonPoints(cx, cy, radius - 2)}" fill="none" stroke="#D9B97A" stroke-width="1.6" opacity="0.5"/>`)
    }
  }

  return {
    decor: parts.join(''),
    panel: { stroke: '#B45309', strokeWidth: 3 },
  }
}

function visorScene(ctx) {
  const parts = []

  for (let index = 0; index <= 15; index += 1) {
    const position = index * 60
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#12395C" stroke-width="1" opacity="0.55"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#12395C" stroke-width="1" opacity="0.55"/>`)
  }

  parts.push(`<circle cx="450" cy="450" r="438" fill="none" stroke="#164B73" stroke-width="2" stroke-dasharray="5 16"/>`)

  const corners = [[30, 30, 1, 1], [870, 30, -1, 1], [30, 870, 1, -1], [870, 870, -1, -1]]
  for (const [x, y, sx, sy] of corners) {
    parts.push(`<path d="M${x} ${y + 96 * sy} V${y} H${x + 96 * sx}" fill="none" stroke="url(#visorAccent)" stroke-width="5" stroke-linecap="round"/>`)
  }

  for (let index = 0; index < 9; index += 1) {
    const x = 60 + index * 96
    parts.push(`<path d="M${x} 26h34" stroke="#22D3EE" stroke-width="3" opacity="0.5"/>`)
    parts.push(`<path d="M${x} 874h34" stroke="#22D3EE" stroke-width="3" opacity="0.5"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#visorAccent)', strokeWidth: 2.5 },
    laser: laserMarkup(ctx, { color: 'url(#visorAccent)' }),
  }
}

function cyberScene(ctx) {
  const random = seededRandom(ctx.seed)
  const parts = [
    `<path d="M36 36H318L360 78H864V864H582L540 822H36Z" fill="none" stroke="url(#labelGradient)" stroke-width="2.5" opacity="0.8"/>`,
    `<path d="M52 52H300L330 82" fill="none" stroke="#F0ABFC" stroke-width="6" opacity="0.6"/>`,
    `<path d="M848 848H600L570 818" fill="none" stroke="#22D3EE" stroke-width="6" opacity="0.6"/>`,
  ]

  for (let index = 0; index < 18; index += 1) {
    const x = 24 + random() * 852
    const y = 24 + random() * 852
    const width = 10 + random() * 64
    const height = 2 + random() * 4
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" fill="${index % 2 ? '#F0ABFC' : '#22D3EE'}" opacity="${(0.25 + random() * 0.5).toFixed(2)}"/>`)
  }

  parts.push(`<path d="M70 210H190V130H300" fill="none" stroke="#22D3EE" stroke-width="2" opacity="0.65"/>`)
  parts.push(`<circle cx="300" cy="130" r="5" fill="#22D3EE"/>`)
  parts.push(`<path d="M830 690H710V770H600" fill="none" stroke="#F0ABFC" stroke-width="2" opacity="0.65"/>`)
  parts.push(`<circle cx="600" cy="770" r="5" fill="#F0ABFC"/>`)

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 2 },
  }
}

function oroScene() {
  const parts = [
    `<rect x="18" y="18" width="864" height="864" rx="14" fill="none" stroke="url(#oroFrame)" stroke-width="8"/>`,
    `<rect x="34" y="34" width="832" height="832" rx="8" fill="none" stroke="url(#oroFrame)" stroke-width="2"/>`,
  ]

  const corners = [[52, 52, 1, 1], [848, 52, -1, 1], [52, 848, 1, -1], [848, 848, -1, -1]]
  for (const [x, y, sx, sy] of corners) {
    parts.push(`<path d="M${x} ${y + 70 * sy} V${y} H${x + 70 * sx}" fill="none" stroke="url(#oroFrame)" stroke-width="4" stroke-linecap="round"/>`)
    parts.push(`<path d="M${x + 18 * sx} ${y + 48 * sy} L${x + 48 * sx} ${y + 18 * sy}" stroke="url(#oroFrame)" stroke-width="2"/>`)
    parts.push(`<circle cx="${x + 26 * sx}" cy="${y + 26 * sy}" r="4" fill="#C9A227"/>`)
  }

  parts.push(
    `<path d="M450 20q30 34 0 68q-30 34 0 68" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M450 880q30-34 0-68q-30-34 0-68" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M20 450q34 30 68 0q34-30 68 0" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
    `<path d="M880 450q-34 30-68 0q-34-30-68 0" fill="none" stroke="url(#oroFrame)" stroke-width="2" opacity="0.8"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { fill: '#FFFDF6', stroke: 'url(#oroFrame)', strokeWidth: 2.5 },
  }
}

function punteadoScene(ctx) {
  const random = seededRandom(ctx.seed ^ 0x51ed270b)
  const parts = [
    `<circle cx="450" cy="450" r="438" fill="none" stroke="#F9A8D4" stroke-width="3" stroke-dasharray="2 16" stroke-linecap="round"/>`,
  ]

  for (let index = 0; index < 150; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const radius = 1 + random() * 6
    const colors = ['#F472B6', '#DB2777', '#FBCFE8', '#9D174D']
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}" fill="${colors[Math.floor(random() * colors.length)]}" opacity="${(0.25 + random() * 0.5).toFixed(2)}"/>`)
  }

  parts.push(
    `<circle cx="110" cy="450" r="80" fill="none" stroke="#DB2777" stroke-width="2" stroke-dasharray="3 10"/>`,
    `<circle cx="790" cy="450" r="80" fill="none" stroke="#DB2777" stroke-width="2" stroke-dasharray="3 10"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: '#F9A8D4', strokeWidth: 2.5 },
  }
}

function manchaScene(ctx) {
  const random = seededRandom(ctx.seed)
  const parts = [
    `<path d="M-80 170C100 40 250 260 430 140C610 20 760 220 980 100V-80H-80Z" fill="#99F6E4" opacity="0.75"/>`,
    `<path d="M-80 760C110 630 250 870 440 730C630 590 770 820 980 680V980H-80Z" fill="#FDE68A" opacity="0.85"/>`,
    `<circle cx="80" cy="450" r="170" fill="#FBCFE8" opacity="0.6"/>`,
    `<circle cx="840" cy="380" r="140" fill="#A7F3D0" opacity="0.65"/>`,
    `<circle cx="800" cy="760" r="90" fill="#FED7AA" opacity="0.6"/>`,
  ]

  for (let index = 0; index < 26; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const radius = 2 + random() * 8
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}" fill="#0F766E" opacity="${(0.12 + random() * 0.2).toFixed(2)}"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { fill: '#FFFFFF', stroke: '#99F6E4', strokeWidth: 3 },
  }
}

function sombraScene() {
  const blocks = [
    [40, 40, 190],
    [670, 40, 190],
    [40, 670, 190],
    [670, 670, 190],
    [300, 20, 300],
    [20, 330, 160],
    [720, 330, 160],
  ]
  const parts = ['<g opacity="0.5" fill="#94A3B8">']

  for (const [x, y, size] of blocks) {
    parts.push(`<rect x="${x + 14}" y="${y + 18}" width="${size}" height="${size}" rx="26"/>`)
  }

  parts.push('</g><g fill="#F1F5F9">')
  for (const [x, y, size] of blocks) {
    parts.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="26"/>`)
  }
  parts.push('</g>')

  for (let index = 0; index < 24; index += 1) {
    parts.push(`<path d="M${index * 50 - 200} 900L${index * 50 + 100} 0" stroke="#CBD5E1" stroke-width="2" opacity="0.6"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { shadow: true, stroke: '#CBD5E1', strokeWidth: 2 },
  }
}

function techScene() {
  const parts = []

  for (let index = 0; index <= 20; index += 1) {
    const position = index * 45
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#1E4E79" stroke-width="1" opacity="0.7"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#1E4E79" stroke-width="1" opacity="0.7"/>`)
  }

  for (const [x, y] of [[60, 60], [840, 60], [60, 840], [840, 840]]) {
    parts.push(`<circle cx="${x}" cy="${y}" r="26" fill="none" stroke="#38BDF8" stroke-width="2"/>`)
    parts.push(`<path d="M${x - 36} ${y}H${x + 36}M${x} ${y - 36}V${y + 36}" stroke="#38BDF8" stroke-width="2"/>`)
    parts.push(`<circle cx="${x}" cy="${y}" r="4" fill="#38BDF8"/>`)
  }

  for (let index = 0; index < 9; index += 1) {
    const x = 90 + index * 90
    parts.push(`<path d="M${x} 18v14M${x} 868v14" stroke="#7DD3FC" stroke-width="2" opacity="0.8"/>`)
  }

  parts.push(
    `<path d="M120 450H220M780 450H680" stroke="#38BDF8" stroke-width="2" stroke-dasharray="8 8" opacity="0.8"/>`,
    `<rect x="70" y="180" width="22" height="22" fill="none" stroke="#38BDF8" stroke-width="2"/>`,
    `<rect x="808" y="700" width="22" height="22" fill="none" stroke="#38BDF8" stroke-width="2"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: '#38BDF8', strokeWidth: 2 },
  }
}

function bicolorScene(ctx) {
  const parts = [
    `<path d="M0 0H${CANVAS_SIZE}L0 ${CANVAS_SIZE}Z" fill="${BICOLOR_A}" opacity="0.12"/>`,
    `<path d="M${CANVAS_SIZE} 0V${CANVAS_SIZE}H0Z" fill="${BICOLOR_B}" opacity="0.12"/>`,
  ]

  for (let index = 0; index < 12; index += 1) {
    const offset = index * 90 - 300
    parts.push(`<path d="M${offset} 900L${offset + 900} 0" stroke="${index % 2 ? BICOLOR_A : BICOLOR_B}" stroke-width="2" stroke-dasharray="8 14" opacity="0.35"/>`)
  }

  parts.push(
    `<circle cx="90" cy="90" r="54" fill="none" stroke="${BICOLOR_A}" stroke-width="8" opacity="0.5"/>`,
    `<circle cx="810" cy="810" r="54" fill="none" stroke="${BICOLOR_B}" stroke-width="8" opacity="0.5"/>`,
    `<circle cx="810" cy="90" r="24" fill="${BICOLOR_B}" opacity="0.4"/>`,
    `<circle cx="90" cy="810" r="24" fill="${BICOLOR_A}" opacity="0.4"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#bicolorStroke)', strokeWidth: 3 },
    laser: laserMarkup(ctx, { color: 'url(#bicolorStroke)', diagonal: true }),
  }
}

function igScene() {
  const parts = [
    `<circle cx="450" cy="450" r="446" fill="none" stroke="url(#labelGradient)" stroke-width="10" opacity="0.55"/>`,
    `<circle cx="450" cy="450" r="420" fill="none" stroke="#F09433" stroke-width="3" opacity="0.8"/>`,
    `<circle cx="450" cy="450" r="430" fill="none" stroke="#BC1888" stroke-width="4" stroke-dasharray="2 16" opacity="0.7"/>`,
    '<g fill="none" stroke="#DC2743" stroke-width="5" opacity="0.6">',
    '<rect x="38" y="38" width="120" height="120" rx="34"/><circle cx="98" cy="98" r="26"/>',
    '<rect x="742" y="38" width="120" height="120" rx="34"/><circle cx="802" cy="98" r="26"/>',
    '<rect x="38" y="742" width="120" height="120" rx="34"/><circle cx="98" cy="802" r="26"/>',
    '</g>',
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function neonScene() {
  const parts = [
    `<rect x="22" y="22" width="856" height="856" rx="34" fill="none" stroke="url(#neonFrameGradient)" stroke-width="6" filter="url(#neonGlow)"/>`,
    `<rect x="38" y="38" width="824" height="824" rx="26" fill="none" stroke="url(#neonFrameGradient)" stroke-width="2" opacity="0.8"/>`,
  ]

  for (let index = 0; index <= 14; index += 1) {
    const position = index * 64
    parts.push(`<path d="M${position} 0V${CANVAS_SIZE}" stroke="#0E7490" stroke-width="1" opacity="0.35"/>`)
    parts.push(`<path d="M0 ${position}H${CANVAS_SIZE}" stroke="#0E7490" stroke-width="1" opacity="0.35"/>`)
  }

  parts.push(
    `<path d="M60 210H180V120H300" fill="none" stroke="#22D3EE" stroke-width="2" opacity="0.7"/>`,
    `<circle cx="300" cy="120" r="5" fill="#22D3EE"/>`,
    `<path d="M840 690H720V780H600" fill="none" stroke="#00F5A0" stroke-width="2" opacity="0.7"/>`,
    `<circle cx="600" cy="780" r="5" fill="#00F5A0"/>`,
  )

  return {
    decor: parts.join(''),
    panel: { fill: '#E8FFF9', stroke: 'url(#neonFrameGradient)', strokeWidth: 3 },
  }
}

function circularScene(ctx) {
  const parts = [
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.5"/>`,
    `<circle cx="450" cy="450" r="410" fill="none" stroke="#ffffff" stroke-width="8" stroke-dasharray="3 22" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="380" fill="none" stroke="#ffd166" stroke-width="3" opacity="0.7"/>`,
  ]

  for (let index = 0; index < 24; index += 1) {
    const angle = (Math.PI * 2 * index) / 24
    const inner = 414
    const outer = index % 2 ? 438 : 428
    parts.push(`<line x1="${(450 + Math.cos(angle) * inner).toFixed(1)}" y1="${(450 + Math.sin(angle) * inner).toFixed(1)}" x2="${(450 + Math.cos(angle) * outer).toFixed(1)}" y2="${(450 + Math.sin(angle) * outer).toFixed(1)}" stroke="#ffffff" stroke-width="3" opacity="0.55"/>`)
  }

  parts.push(circularDecorations(450, 450, 440, ctx.box.size / 2, ctx.seed))

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function liquidScene() {
  const parts = [
    `<path d="M-60 170C120 40 260 260 440 140C620 20 760 220 960 100V-60H-60Z" fill="#FF512F" opacity="0.8"/>`,
    `<path d="M-60 760C120 640 260 860 440 740C620 620 760 820 960 700V960H-60Z" fill="#DD2476" opacity="0.8"/>`,
    `<circle cx="90" cy="450" r="160" fill="#FFD166" opacity="0.7"/>`,
    `<circle cx="820" cy="380" r="130" fill="#FF512F" opacity="0.6"/>`,
    `<circle cx="820" cy="780" r="110" fill="#DD2476" opacity="0.6"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFF7ED" stroke-width="2" stroke-dasharray="8 12" opacity="0.7"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { fill: '#FFF7ED', stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function degradadoScene() {
  const parts = [
    `<rect x="22" y="22" width="856" height="856" rx="30" fill="none" stroke="url(#degradadoBorder)" stroke-width="4"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="url(#labelGradient)" stroke-width="10" opacity="0.4"/>`,
    `<circle cx="450" cy="450" r="410" fill="none" stroke="url(#labelGradient)" stroke-width="2" stroke-dasharray="10 12" opacity="0.7"/>`,
  ]

  for (let index = 0; index < 12; index += 1) {
    parts.push(`<line x1="${index * 90 - 100}" y1="900" x2="${index * 90 + 100}" y2="0" stroke="url(#labelGradient)" stroke-width="3" opacity="0.3"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#degradadoBorder)', strokeWidth: 3 },
  }
}

function fotoScene(ctx) {
  const parts = []

  if (ctx.backgroundDataUri) {
    parts.push(
      `<image x="0" y="0" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" preserveAspectRatio="xMidYMid slice" filter="url(#photoBlur)" href="${ctx.backgroundDataUri}" xlink:href="${ctx.backgroundDataUri}"/>`,
      `<rect width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" fill="#0B0B12" opacity="0.35"/>`,
    )
  }

  for (let index = 0; index < 10; index += 1) {
    parts.push(`<rect x="24" y="${40 + index * 84}" width="26" height="46" rx="6" fill="#F8FAFC" opacity="0.55"/>`)
    parts.push(`<rect x="850" y="${40 + index * 84}" width="26" height="46" rx="6" fill="#F8FAFC" opacity="0.55"/>`)
  }

  parts.push(`<path d="M50 110V50H110M790 50H850V110M50 790V850H110M850 790V850H790" fill="none" stroke="#F8FAFC" stroke-width="4" opacity="0.7"/>`)

  return {
    decor: parts.join(''),
    panel: { stroke: '#CBD5E1', strokeWidth: 3 },
  }
}

function azulScene() {
  const parts = [
    `<circle cx="450" cy="450" r="445" fill="none" stroke="#E0F2FE" stroke-width="3" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="415" fill="none" stroke="#BAE6FD" stroke-width="10" opacity="0.5"/>`,
    `<path d="M0 300Q150 220 300 300T600 300T900 300" fill="none" stroke="#E0F2FE" stroke-width="6" opacity="0.6"/>`,
    `<path d="M0 620Q150 540 300 620T600 620T900 620" fill="none" stroke="#E0F2FE" stroke-width="6" opacity="0.6"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function verdeScene() {
  const parts = [
    `<circle cx="450" cy="450" r="445" fill="none" stroke="#DCFCE7" stroke-width="3" opacity="0.7"/>`,
    `<circle cx="450" cy="450" r="415" fill="none" stroke="#BBF7D0" stroke-width="10" opacity="0.5"/>`,
    `<path d="M0 250Q150 330 300 250T600 250T900 250" fill="none" stroke="#DCFCE7" stroke-width="6" opacity="0.6"/>`,
    `<path d="M0 650Q150 730 300 650T600 650T900 650" fill="none" stroke="#DCFCE7" stroke-width="6" opacity="0.6"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

function badgeScene(ctx) {
  const panel = scanPanel(ctx)
  const parts = [
    `<circle cx="450" cy="430" r="400" fill="#3949AB" opacity="0.35"/>`,
    `<circle cx="450" cy="430" r="330" fill="none" stroke="url(#badgeAccent)" stroke-width="2" stroke-dasharray="6 14" opacity="0.8"/>`,
    `<circle cx="120" cy="180" r="60" fill="#00C6FF" opacity="0.25"/>`,
    `<circle cx="790" cy="700" r="80" fill="#0072FF" opacity="0.25"/>`,
  ]
  const frame = focusBrackets({
    x: panel.x - 14,
    y: panel.y - 14,
    size: panel.width + 28,
    length: 64,
    width: 8,
  })

  return {
    decor: parts.join(''),
    frame,
    panel: { stroke: 'url(#badgeAccent)', strokeWidth: 3 },
  }
}

function memphisScene(ctx) {
  return {
    decor: memphisBackground(ctx.seed),
    panel: { stroke: '#1a237e', strokeWidth: 3 },
  }
}

function reliefScene() {
  const parts = [
    `<rect x="40" y="40" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="610" y="40" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="40" y="610" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<rect x="610" y="610" width="250" height="250" rx="40" fill="#FFFFFF" opacity="0.55"/>`,
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { shadow: true, stroke: '#D7DEE8', strokeWidth: 2 },
  }
}

function appScene() {
  const parts = [
    `<rect x="32" y="32" width="180" height="180" rx="58" fill="url(#appGradient)" opacity="0.5"/>`,
    `<rect x="688" y="688" width="180" height="180" rx="58" fill="url(#appGradient)" opacity="0.5"/>`,
    `<circle cx="820" cy="120" r="70" fill="#6A11CB" opacity="0.25"/>`,
    `<circle cx="90" cy="780" r="90" fill="#2575FC" opacity="0.25"/>`,
    `<ellipse cx="450" cy="90" rx="220" ry="50" fill="#FFFFFF" opacity="0.45"/>`,
  ]

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#appGradient)', strokeWidth: 3 },
  }
}

function mosaicScene(ctx) {
  const random = seededRandom(ctx.seed ^ 0x7f4a7c15)
  const colors = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#1A535C']
  const parts = [
    `<circle cx="450" cy="450" r="440" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="12 10" opacity="0.8"/>`,
  ]

  for (let index = 0; index < 40; index += 1) {
    const x = random() * CANVAS_SIZE
    const y = random() * CANVAS_SIZE
    const side = 10 + random() * 34
    const angle = (random() * 20 - 10).toFixed(1)
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${side.toFixed(1)}" height="${side.toFixed(1)}" rx="4" fill="${colors[Math.floor(random() * colors.length)]}" opacity="${(0.35 + random() * 0.4).toFixed(2)}" transform="rotate(${angle} ${(x + side / 2).toFixed(1)} ${(y + side / 2).toFixed(1)})"/>`)
  }

  return {
    decor: parts.join(''),
    panel: { stroke: 'url(#labelGradient)', strokeWidth: 3 },
  }
}

export const SCENES = {
  ig: igScene,
  neon: neonScene,
  circular: circularScene,
  liquid: liquidScene,
  degradado: degradadoScene,
  foto: fotoScene,
  azul: azulScene,
  verde: verdeScene,
  badge: badgeScene,
  memphis: memphisScene,
  '3d': reliefScene,
  app: appScene,
  mosaic: mosaicScene,
  hexagono: hexagonoScene,
  visor: visorScene,
  cyber: cyberScene,
  oro: oroScene,
  punteado: punteadoScene,
  mancha: manchaScene,
  sombra: sombraScene,
  tech: techScene,
  bicolor: bicolorScene,
}