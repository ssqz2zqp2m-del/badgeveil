// A deterministic PNG fixture. All artwork and metadata are synthetic.
// Regenerate with Node 22+ using: node examples/generate.mjs
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const size = 384
const samples = 3 // supersample in both axes to smooth the polygon edges
const scale = size * samples
const pixels = new Uint32Array(scale * scale)

// Draw a circular night sky with two orbital tracks and a notched outer rim.
for (let y = 0; y < scale; y++) {
  for (let x = 0; x < scale; x++) {
    const u = (x + 0.5) / samples - size / 2
    const v = (y + 0.5) / samples - size / 2
    const r = Math.hypot(u, v)
    if (r > 183) continue
    const t = Math.atan2(v, u)
    const light = Math.cos(t + 2.3)
    const haze = Math.max(0, 1 - Math.hypot(u + 54, v - 76) / 225)
    let color = ((10 + 36 * haze) << 16) | ((19 + 23 * haze) << 8) | (48 + 74 * haze)
    if (r > 179.5) color = 0x0d173b
    else if (r > 174) color = light > 0.2 ? 0x88f5de : 0x8177ff
    else if (r > 147) color = 0x111933
    else if (r > 145.5) color = 0x6369ae
    if (r > 155 && r < 166 && Math.cos(48 * t) > 0.967) color = 0x6375ba
    if (r > 152 && r < 169 && Math.cos(8 * t) > 0.998) color = 0x91fade
    if (Math.abs(Math.hypot(u + 7, v - 4) - 109) < 0.52) color = 0x3d4a8b
    if (Math.abs(Math.hypot(u + 7, v - 4) - 114) < 0.45) color = 0x3d4a8b
    pixels[y * scale + x] = color
  }
}

// Fill triangles by scanline. Each facet shares exact vertices with its neighbors.
function triangle(color, ...points) {
  const edges = points.map(([x, y], i) => {
    const [xx, yy] = points[(i + 1) % 3]
    return { x, y, xx, yy }
  })
  for (let line = 0; line < scale; line++) {
    const v = (line + 0.5) / samples
    const cuts = edges.filter(({ y, yy }) => (y > v) !== (yy > v))
      .map(({ x, y, xx, yy }) => Math.ceil((x + (v - y) * (xx - x) / (yy - y)) * samples - 0.5))
    if (cuts.length === 2) {
      const offset = line * scale
      pixels.fill(color, offset + Math.min(...cuts), offset + Math.max(...cuts))
    }
  }
}

// A folded bird in flight, seen from the side.
const wing = [88, 91], ridge = [140, 172], base = [189, 204]
const tip = [179, 69], neck = [222, 177], chest = [232, 215]
const belly = [151, 236], tail = [97, 294], chin = [264, 167]
const crown = [245, 142], beak = [316, 129], brow = [267, 148]
triangle(0x7865f6, tip, neck, base)
triangle(0xbdbdff, tip, [179, 154], base)
triangle(0x4f50d7, [179, 154], neck, base)
triangle(0x6860ec, [91, 250], base, belly)
triangle(0x9286ff, tail, base, belly)
triangle(0x4b54da, tail, belly, [170, 228])
triangle(0xe5fff6, wing, neck, base)
triangle(0x70f9db, wing, ridge, base)
triangle(0x2cd0c2, [108, 178], ridge, base)
triangle(0x6383ff, [108, 178], base, [153, 208])
triangle(0x6660ea, [153, 208], base, belly)
triangle(0xa8fcf2, base, neck, chest)
triangle(0x52e6d4, base, belly, chest)
triangle(0x439bdc, [157, 235], chest, [196, 238])
triangle(0xf2fff8, neck, crown, chin)
triangle(0x50e1ce, neck, chin, chest)
triangle(0x9cfae4, crown, brow, chin)
triangle(0xc3beff, brow, beak, [266, 157])
triangle(0x95a1ff, [266, 157], beak, chin)
triangle(0x14274b, [245, 154], [255, 154], [249, 159])

for (const [x, y, r] of [[83, 200, 9], [250, 98, 7], [268, 251, 13], [239, 271, 5]]) {
  for (const direction of [-1, 1]) {
    triangle(0x9affea, [x, y - r], [x + direction * r * 0.24, y], [x, y + r])
    triangle(0x9affea, [x - r * 0.8, y], [x, y + direction * r * 0.22], [x + r * 0.8, y])
  }
}

// Pack RGBA rows, leaving the first byte of each row at filter type 0.
const stride = size * 4 + 1
const scanlines = Buffer.alloc(stride * size)
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    let red = 0, green = 0, blue = 0, count = 0
    for (let j = 0; j < samples; j++) {
      for (let i = 0; i < samples; i++) {
        const color = pixels[(y * samples + j) * scale + x * samples + i]
        if (!color) continue
        red += color >> 16
        green += (color >> 8) & 255
        blue += color & 255
        count++
      }
    }
    if (count) {
      const rgba = [red / count, green / count, blue / count, 255 * count / samples ** 2]
      scanlines.set(rgba.map(Math.round), y * stride + x * 4 + 1)
    }
  }
}

function uint32(n) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(n)
  return bytes
}

function chunk(type, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type), data])
  return Buffer.concat([uint32(data.length), body, uint32(crc32(body))])
}

const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk('IHDR', Buffer.concat([uint32(size), uint32(size), Buffer.from([8, 6, 0, 0, 0])])),
  chunk('iTXt', Buffer.from('openbadgecredential\0\0\0\0\0' + JSON.stringify({
    example: 'Fictional BadgeVeil demo. Not a valid credential.',
    id: 'https://example.invalid/demo',
    recipient: 'demo@example.invalid',
  }))),
  chunk('tEXt', Buffer.from('Comment\0Synthetic metadata for testing only.')),
  chunk('tIME', Buffer.from([7, 232, 1, 1, 0, 0, 0])), // 2024-01-01 UTC
  chunk('IDAT', deflateSync(scanlines, { level: 9 })),
  chunk('IEND'),
])
writeFileSync(new URL('demo-badge.png', import.meta.url), png)
