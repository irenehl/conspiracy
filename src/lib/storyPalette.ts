export type StoryPalette = {
  accent: string
  danger: string
  muted: string
}

const HEX = /^#[0-9A-Fa-f]{6}$/

export function isStoryPalette(v: unknown): v is StoryPalette {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.accent === 'string' &&
    typeof o.danger === 'string' &&
    typeof o.muted === 'string' &&
    HEX.test(o.accent) &&
    HEX.test(o.danger) &&
    HEX.test(o.muted)
  )
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function hslToHex(hDeg: number, s: number, l: number): string {
  const hn = ((((hDeg % 360) + 360) % 360) / 360)
  const sat = Math.min(1, Math.max(0, s))
  const lit = Math.min(1, Math.max(0, l))
  const hue2rgb = (p: number, q: number, t: number) => {
    let u = t
    if (u < 0) u += 1
    if (u > 1) u -= 1
    if (u < 1 / 6) return p + (q - p) * 6 * u
    if (u < 1 / 2) return q
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6
    return p
  }
  let r: number
  let g: number
  let b: number
  if (sat === 0) {
    r = g = b = lit
  } else {
    const q = lit < 0.5 ? lit * (1 + sat) : lit + sat - lit * sat
    const p = 2 * lit - q
    r = hue2rgb(p, q, hn + 1 / 3)
    g = hue2rgb(p, q, hn)
    b = hue2rgb(p, q, hn - 1 / 3)
  }
  const R = Math.round(255 * r)
    .toString(16)
    .padStart(2, '0')
  const G = Math.round(255 * g)
    .toString(16)
    .padStart(2, '0')
  const B = Math.round(255 * b)
    .toString(16)
    .padStart(2, '0')
  return `#${R}${G}${B}`
}

/** Deterministic palette from narrative/keyword when API omits colors or for legacy saves. */
export function deriveStoryPalette(seed: string): StoryPalette {
  const h = hashString(seed || 'fallback')
  const hueA = h % 360
  const hueB = (hueA + 28 + ((h >>> 7) % 48)) % 360
  const hueC = (hueA + 168 + ((h >>> 15) % 36)) % 360
  return {
    accent: hslToHex(hueA, 0.52, 0.55),
    danger: hslToHex(hueB, 0.58, 0.5),
    muted: hslToHex(hueC, 0.22, 0.48),
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!HEX.test(hex)) return null
  const n = parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function mixWithBlack(hex: string, t: number): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  const u = Math.min(1, Math.max(0, t))
  const r = Math.round(rgb.r * (1 - u))
  const g = Math.round(rgb.g * (1 - u))
  const b = Math.round(rgb.b * (1 - u))
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
}

const PALETTE_VAR_KEYS = [
  '--palette-amber',
  '--palette-blood',
  '--palette-sick',
  '--scanline-color',
] as const

export function storyPaletteCssVars(
  palette: StoryPalette,
  theme: 'dark' | 'light',
): Record<(typeof PALETTE_VAR_KEYS)[number], string> {
  if (theme === 'dark') {
    const rgb = hexToRgb(palette.accent)
    const scan =
      rgb != null
        ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.2)`
        : 'rgba(40, 95, 72, 0.2)'
    return {
      '--palette-amber': palette.accent,
      '--palette-blood': palette.danger,
      '--palette-sick': palette.muted,
      '--scanline-color': scan,
    }
  }
  return {
    '--palette-amber': mixWithBlack(palette.accent, 0.38),
    '--palette-blood': mixWithBlack(palette.danger, 0.22),
    '--palette-sick': mixWithBlack(palette.muted, 0.28),
    '--scanline-color': (() => {
      const mixed = mixWithBlack(palette.accent, 0.38)
      const rgb = hexToRgb(mixed)
      if (!rgb) return 'rgba(45, 85, 65, 0.08)'
      return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.08)`
    })(),
  }
}

export function clearStoryPaletteDom(root: HTMLElement): void {
  for (const key of PALETTE_VAR_KEYS) {
    root.style.removeProperty(key)
  }
}

export function applyStoryPaletteDom(
  root: HTMLElement,
  palette: StoryPalette,
  theme: 'dark' | 'light',
): void {
  const vars = storyPaletteCssVars(palette, theme)
  for (const key of PALETTE_VAR_KEYS) {
    root.style.setProperty(key, vars[key])
  }
}
