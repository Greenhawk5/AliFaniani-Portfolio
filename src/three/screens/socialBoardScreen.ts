import { SOCIAL_ICON_DEFS } from '@/components/ui/socialIconPaths'
import type { LinkItem } from '@/data/types'

export const SOCIAL_BOARD_WIDTH = 640
export const SOCIAL_BOARD_HEIGHT = 860
export const SOCIAL_TRANSITION_DURATION = 0.45

export const SOCIAL_MEDALLION_CENTER_Y = 368
export const SOCIAL_MEDALLION_OUTER_RADIUS = 136
export const SOCIAL_MEDALLION_INNER_RADIUS = 122
export const SOCIAL_ICON_BASE_SIZE = 164

const FOOTER_RULE_Y = 758
const FOOTER_Y = 814
const FOOTER_MARGIN_X = 44
const DOT_RADIUS = 4
const ACTIVE_PILL_WIDTH = 18
const DOT_HEIGHT = 8
const DOT_GAP = 12
const LABEL_MIN_GAP = 28

/**
 * Per-platform uniform scale multipliers calibrated to each SVG's real path
 * bounding box inside its viewBox so all logos share balanced optical weight
 * inside the 244px inner medallion well without clipping or distortion.
 */
const ICON_OPTICAL_SCALES: Record<string, number> = {
  github: 158 / SOCIAL_ICON_BASE_SIZE,
  telegram: 170 / SOCIAL_ICON_BASE_SIZE,
  email: 176 / SOCIAL_ICON_BASE_SIZE,
  'hugging face': 180 / SOCIAL_ICON_BASE_SIZE,
  huggingface: 180 / SOCIAL_ICON_BASE_SIZE,
  linkedin: 186 / SOCIAL_ICON_BASE_SIZE,
}

export function getSocialIconSize(label: string): number {
  const factor = ICON_OPTICAL_SCALES[label.trim().toLowerCase()] ?? 1
  return Math.round(SOCIAL_ICON_BASE_SIZE * factor)
}

export interface SocialPlatformTheme {
  /** Primary platform accent color used for bezel diffuser rim, ring, active dot, and tick. */
  accent: string
  /** Subtle ambient wall spill / halo color harmonized with the room. */
  glow: string
  /** High-contrast core tint used for crisp icon rendering on dark glass. */
  iconCore: string
}

const PLATFORM_THEMES: Record<string, SocialPlatformTheme> = {
  github: {
    accent: '#c2d2eb',
    glow: '#7e9ac9',
    iconCore: '#dce5f4',
  },
  linkedin: {
    accent: '#3b9eff',
    glow: '#2478d9',
    iconCore: '#7cc0ff',
  },
  telegram: {
    accent: '#38bdf8',
    glow: '#1e9ad6',
    iconCore: '#74d4fc',
  },
  'hugging face': {
    accent: '#f5b83d',
    glow: '#d48f18',
    iconCore: '#f8cb5e',
  },
  huggingface: {
    accent: '#f5b83d',
    glow: '#d48f18',
    iconCore: '#f8cb5e',
  },
  email: {
    accent: '#39ff8b',
    glow: '#22c968',
    iconCore: '#6ef5a8',
  },
  x: {
    accent: '#cbd5e1',
    glow: '#94a3b8',
    iconCore: '#dfe7f0',
  },
  twitter: {
    accent: '#38bdf8',
    glow: '#1e9ad6',
    iconCore: '#74d4fc',
  },
  youtube: {
    accent: '#ff5252',
    glow: '#d63636',
    iconCore: '#ff8a8a',
  },
  discord: {
    accent: '#7c8cff',
    glow: '#5867d9',
    iconCore: '#a5b0ff',
  },
  instagram: {
    accent: '#f472b6',
    glow: '#cf4f92',
    iconCore: '#f9a3cf',
  },
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const r = Math.round(hue2rgb(p, q, h + 1 / 3) * 255)
  const g = Math.round(hue2rgb(p, q, h) * 255)
  const b = Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  return (
    '#' +
    [r, g, b]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  )
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim()
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16)
    const g = Number.parseInt(clean[1] + clean[1], 16)
    const b = Number.parseInt(clean[2] + clean[2], 16)
    return { r, g, b }
  }
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0
  return { r, g, b }
}

/**
 * Returns a curated, dark-room-calibrated single-accent palette per social
 * platform, with a restrained deterministic fallback for custom CMS links.
 */
export function getSocialPlatformTheme(label: string, index = 0): SocialPlatformTheme {
  const normalized = label.trim().toLowerCase()
  const known = PLATFORM_THEMES[normalized]
  if (known) return known

  // Deterministic restrained hue for custom platforms added via CMS
  let hash = index * 37
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0
  }
  const h = ((hash % 360) / 360 + 0.55) % 1
  const accent = hslToHex(h, 0.62, 0.62)
  const glow = hslToHex(h, 0.56, 0.50)
  const iconCore = hslToHex(h, 0.68, 0.76)
  return { accent, glow, iconCore }
}

export interface PlatformLabelLayout {
  text: string
  x: number
  y: number
  fontSize: number
  font: string
  maxWidth: number
  dotsStartX: number
}

function computeDotsStripWidth(totalDots: number): number {
  if (totalDots <= 0) return 0
  const inactiveCount = Math.max(0, totalDots - 1)
  return inactiveCount * (DOT_RADIUS * 2) + ACTIVE_PILL_WIDTH + inactiveCount * DOT_GAP
}

/**
 * Computes bottom-left platform label placement and adaptive sizing so the
 * label always maintains generous padding and never collides with bottom-right
 * pagination indicators.
 */
export function computePlatformLabelLayout(
  label: string,
  totalDots: number,
  measureWidth: (text: string, font: string) => number
): PlatformLabelLayout {
  const stripWidth = computeDotsStripWidth(totalDots)
  const rightEdge = SOCIAL_BOARD_WIDTH - FOOTER_MARGIN_X
  const dotsStartX = rightEdge - stripWidth
  const maxWidth = Math.max(
    140,
    (totalDots > 0 ? dotsStartX - LABEL_MIN_GAP : rightEdge) - FOOTER_MARGIN_X
  )

  const trimmed = label.trim() || 'Social'
  let fontSize = 34
  let font = `600 ${fontSize}px Inter, system-ui, sans-serif`

  while (fontSize > 24 && measureWidth(trimmed, font) > maxWidth) {
    fontSize -= 2
    font = `600 ${fontSize}px Inter, system-ui, sans-serif`
  }

  let displayText = trimmed
  if (measureWidth(displayText, font) > maxWidth) {
    while (displayText.length > 3 && measureWidth(`${displayText}...`, font) > maxWidth) {
      displayText = displayText.slice(0, -1)
    }
    displayText = `${displayText}...`
  }

  return {
    text: displayText,
    x: FOOTER_MARGIN_X,
    y: FOOTER_Y,
    fontSize,
    font,
    maxWidth,
    dotsStartX,
  }
}

function parseViewBoxSize(viewBox?: string): number {
  if (!viewBox) return 24
  const parts = viewBox.trim().split(/\s+/).map(Number)
  if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
    return Math.max(parts[2], parts[3]) || 24
  }
  return 24
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    return
  }
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function drawSocialIcon(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  if (typeof Path2D === 'undefined') return
  const def = SOCIAL_ICON_DEFS[label] ?? SOCIAL_ICON_DEFS.Email
  const viewSize = parseViewBoxSize(def.viewBox)
  const scale = size / viewSize
  const lineW = (1.95 * viewSize) / 24
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(scale, scale)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const d of def.fill) {
    ctx.fillStyle = color
    if (def.fillRule) {
      ctx.fill(new Path2D(d), def.fillRule)
    } else {
      ctx.fill(new Path2D(d))
    }
  }
  for (const d of def.stroke) {
    ctx.strokeStyle = color
    ctx.lineWidth = lineW
    ctx.stroke(new Path2D(d))
  }
  ctx.restore()
}

function drawHfSvgImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  cx: number,
  cy: number,
  size: number
) {
  const nw = image.naturalWidth || image.width || size
  const nh = image.naturalHeight || image.height || size
  const ratio = Math.min(size / nw, size / nh)
  const width = nw * ratio
  const height = nh * ratio
  ctx.drawImage(image, cx - width / 2, cy - height / 2, width, height)
}

export interface DrawSocialSlideOptions {
  links: readonly LinkItem[]
  index: number
  hfImage?: HTMLImageElement | null
}

/**
 * Renders a single social platform slide onto a 2D canvas context with
 * restrained single-accent illumination, centered icon medallion, bottom-left
 * platform name, and platform-harmonized pagination indicators.
 */
export function drawSocialSlideToContext(
  ctx: CanvasRenderingContext2D,
  { links, index, hfImage = null }: DrawSocialSlideOptions
): void {
  const W = SOCIAL_BOARD_WIDTH
  const H = SOCIAL_BOARD_HEIGHT

  ctx.clearRect(0, 0, W, H)

  // Deep obsidian display glass background
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#090d17')
  bg.addColorStop(1, '#070a12')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // Subtle recessed glass hairline inside the physical bezel
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(14, 14, W - 28, H - 28)

  if (links.length === 0) return

  const safeIndex = ((index % links.length) + links.length) % links.length
  const link = links[safeIndex]
  const theme = getSocialPlatformTheme(link.label, safeIndex)
  const { r, g, b } = hexToRgb(theme.accent)
  const accentAlpha = (a: number) => `rgba(${r}, ${g}, ${b}, ${a})`

  const centerX = W / 2
  const centerY = SOCIAL_MEDALLION_CENTER_Y

  // Soft atmospheric halo radiating outside the medallion ring (kept restrained so
  // it supports the logo without washing out center contrast or triggering bloom clip)
  const glow = ctx.createRadialGradient(
    centerX,
    centerY,
    SOCIAL_MEDALLION_INNER_RADIUS,
    centerX,
    centerY,
    235
  )
  glow.addColorStop(0, accentAlpha(0.09))
  glow.addColorStop(0.55, accentAlpha(0.03))
  glow.addColorStop(1, 'transparent')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  // Outer medallion ring with subtle translucent rim tint
  ctx.beginPath()
  ctx.arc(centerX, centerY, SOCIAL_MEDALLION_OUTER_RADIUS, 0, Math.PI * 2)
  ctx.fillStyle = accentAlpha(0.04)
  ctx.fill()
  ctx.strokeStyle = accentAlpha(0.68)
  ctx.lineWidth = 2.5
  ctx.stroke()

  // Dark obsidian contrast plate inside the inner ring: physically separates icon
  // legibility from the surrounding halo so fine logo contours remain razor sharp
  const plateGrad = ctx.createRadialGradient(
    centerX,
    centerY - 18,
    12,
    centerX,
    centerY,
    SOCIAL_MEDALLION_INNER_RADIUS
  )
  plateGrad.addColorStop(0, 'rgba(13, 19, 32, 0.96)')
  plateGrad.addColorStop(1, 'rgba(7, 11, 20, 0.98)')
  ctx.beginPath()
  ctx.arc(centerX, centerY, SOCIAL_MEDALLION_INNER_RADIUS, 0, Math.PI * 2)
  ctx.fillStyle = plateGrad
  ctx.fill()
  ctx.strokeStyle = accentAlpha(0.18)
  ctx.lineWidth = 1.4
  ctx.stroke()

  // Platform icon: single crisp, Bloom-safe pass scaled cleanly by optical footprint
  const iconSize = getSocialIconSize(link.label)
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 2
  if (link.label === 'Hugging Face' && hfImage) {
    drawHfSvgImage(ctx, hfImage, centerX, centerY, iconSize)
  } else {
    drawSocialIcon(ctx, link.label, centerX, centerY, iconSize, theme.iconCore)
  }
  ctx.restore()

  // Integrated footer separator + subtle platform-colored accent tick
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
  ctx.fillRect(FOOTER_MARGIN_X, FOOTER_RULE_Y, W - FOOTER_MARGIN_X * 2, 1.5)
  ctx.fillStyle = accentAlpha(0.85)
  ctx.fillRect(FOOTER_MARGIN_X, FOOTER_RULE_Y - 0.5, 28, 2.5)

  // Bottom-left social platform name integrated cleanly into the board footer
  const labelLayout = computePlatformLabelLayout(link.label, links.length, (text, font) => {
    ctx.font = font
    return ctx.measureText(text).width
  })

  ctx.save()
  ctx.font = labelLayout.font
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
  ctx.shadowBlur = 8
  ctx.fillStyle = '#eef2f8'
  ctx.fillText(labelLayout.text, labelLayout.x, labelLayout.y)
  ctx.restore()

  // Bottom-right pagination indicators matching the active platform accent
  let cursorX = labelLayout.dotsStartX
  for (let i = 0; i < links.length; i++) {
    const isActive = i === safeIndex
    if (isActive) {
      ctx.fillStyle = theme.accent
      drawRoundedRectPath(
        ctx,
        cursorX,
        FOOTER_Y - DOT_HEIGHT / 2,
        ACTIVE_PILL_WIDTH,
        DOT_HEIGHT,
        DOT_HEIGHT / 2
      )
      ctx.fill()
      cursorX += ACTIVE_PILL_WIDTH + DOT_GAP
    } else {
      ctx.beginPath()
      ctx.arc(cursorX + DOT_RADIUS, FOOTER_Y, DOT_RADIUS, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
      ctx.fill()
      cursorX += DOT_RADIUS * 2 + DOT_GAP
    }
  }
}

export interface SocialBoardRenderer {
  canvas: HTMLCanvasElement
  getActiveIndex: () => number
  getActiveTheme: () => SocialPlatformTheme
  goTo: (index: number, nowSeconds?: number) => void
  advance: (nowSeconds?: number) => void
  back: (nowSeconds?: number) => void
  setHfImage: (image: HTMLImageElement | null) => void
  forceRender: () => void
  update: (nowSeconds: number) => boolean
}

export function createSocialBoardRenderer(
  links: readonly LinkItem[],
  options: { reducedMotion?: boolean } = {}
): SocialBoardRenderer {
  const canvas = document.createElement('canvas')
  canvas.width = SOCIAL_BOARD_WIDTH
  canvas.height = SOCIAL_BOARD_HEIGHT
  const ctx = canvas.getContext('2d')!

  const snapshot = document.createElement('canvas')
  snapshot.width = SOCIAL_BOARD_WIDTH
  snapshot.height = SOCIAL_BOARD_HEIGHT
  const sctx = snapshot.getContext('2d')!

  let activeIndex = 0
  let transitionStart = -1
  let isDirty = true
  let hfImage: HTMLImageElement | null = null
  const reducedMotion = Boolean(options.reducedMotion)

  const renderCurrent = () => {
    drawSocialSlideToContext(ctx, { links, index: activeIndex, hfImage })
  }

  renderCurrent()

  const startTransition = (targetIndex: number, nowSeconds: number) => {
    if (links.length === 0) return
    const nextIdx = ((targetIndex % links.length) + links.length) % links.length
    if (nextIdx === activeIndex) return

    if (reducedMotion || links.length <= 1) {
      activeIndex = nextIdx
      transitionStart = -1
      renderCurrent()
      isDirty = true
      return
    }

    sctx.clearRect(0, 0, SOCIAL_BOARD_WIDTH, SOCIAL_BOARD_HEIGHT)
    sctx.drawImage(canvas, 0, 0)
    activeIndex = nextIdx
    transitionStart = nowSeconds
    isDirty = true
  }

  return {
    canvas,
    getActiveIndex: () => activeIndex,
    getActiveTheme: () => {
      const link = links[activeIndex]
      return getSocialPlatformTheme(link?.label ?? 'Email', activeIndex)
    },
    goTo(index, nowSeconds = performance.now() / 1000) {
      startTransition(index, nowSeconds)
    },
    advance(nowSeconds = performance.now() / 1000) {
      startTransition(activeIndex + 1, nowSeconds)
    },
    back(nowSeconds = performance.now() / 1000) {
      startTransition(activeIndex - 1, nowSeconds)
    },
    setHfImage(image) {
      hfImage = image
      renderCurrent()
      isDirty = true
    },
    forceRender() {
      renderCurrent()
      isDirty = true
    },
    update(nowSeconds: number): boolean {
      if (transitionStart >= 0) {
        const elapsed = nowSeconds - transitionStart
        const t = Math.min(1, Math.max(0, elapsed / SOCIAL_TRANSITION_DURATION))
        const eased = t * t * (3 - 2 * t)

        renderCurrent()

        if (t < 1) {
          ctx.save()
          ctx.globalAlpha = 1 - eased
          ctx.drawImage(snapshot, 0, 0)
          ctx.restore()
          return true
        }

        ctx.globalAlpha = 1
        transitionStart = -1
        isDirty = false
        return true
      }

      if (isDirty) {
        isDirty = false
        return true
      }

      return false
    },
  }
}

