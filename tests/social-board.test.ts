/**
 * Unit tests for the 3D Social Board screen layout, lighting themes,
 * bottom-left platform label composition, and dirty-flag crossfade renderer.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { socialLinks } from '../src/data/links'
import {
  computePlatformLabelLayout,
  createSocialBoardRenderer,
  drawSocialSlideToContext,
  getSocialIconSize,
  getSocialPlatformTheme,
  hexToRgb,
  SOCIAL_BOARD_HEIGHT,
  SOCIAL_BOARD_WIDTH,
  SOCIAL_ICON_BASE_SIZE,
  SOCIAL_MEDALLION_INNER_RADIUS,
  SOCIAL_MEDALLION_OUTER_RADIUS,
  SOCIAL_TRANSITION_DURATION,
} from '../src/three/screens/socialBoardScreen'

interface RecordedDraw {
  fillTextCalls: Array<{ text: string; x: number; y: number; fillStyle: unknown; textAlign: string }>
  fillStyles: unknown[]
  strokeStyles: unknown[]
}

function createMock2DContext() {
  const recorded: RecordedDraw = {
    fillTextCalls: [],
    fillStyles: [],
    strokeStyles: [],
  }

  let currentFillStyle: unknown = '#000000'
  let currentStrokeStyle: unknown = '#000000'
  let currentTextAlign = 'left'
  let currentFont = '16px Inter'

  const gradientStub = () => ({
    addColorStop: vi.fn(),
  })

  const ctx = {
    get fillStyle() {
      return currentFillStyle
    },
    set fillStyle(v: unknown) {
      currentFillStyle = v
      recorded.fillStyles.push(v)
    },
    get strokeStyle() {
      return currentStrokeStyle
    },
    set strokeStyle(v: unknown) {
      currentStrokeStyle = v
      recorded.strokeStyles.push(v)
    },
    get textAlign() {
      return currentTextAlign
    },
    set textAlign(v: string) {
      currentTextAlign = v
    },
    get font() {
      return currentFont
    },
    set font(v: string) {
      currentFont = v
    },
    textBaseline: 'alphabetic',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetY: 0,
    globalAlpha: 1,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(gradientStub),
    createRadialGradient: vi.fn(gradientStub),
    measureText: vi.fn((text: string) => {
      const sizeMatch = /(\d+)px/.exec(currentFont)
      const px = sizeMatch ? Number(sizeMatch[1]) : 24
      return { width: text.length * px * 0.56 }
    }),
    fillText: vi.fn((text: string, x: number, y: number) => {
      recorded.fillTextCalls.push({
        text,
        x,
        y,
        fillStyle: currentFillStyle,
        textAlign: currentTextAlign,
      })
    }),
  }

  return { ctx: ctx as unknown as CanvasRenderingContext2D, recorded }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('3D Social Board Lighting & Platform Label System', () => {
  it('assigns cohesive single-accent dark-room themes for all portfolio platforms', () => {
    expect(socialLinks.length).toBeGreaterThanOrEqual(5)
    const themes = socialLinks.map((link, index) => getSocialPlatformTheme(link.label, index))

    for (const theme of themes) {
      expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/i)
      expect(theme.glow).toMatch(/^#[0-9a-f]{6}$/i)
      expect(theme.iconCore).toMatch(/^#[0-9a-f]{6}$/i)
    }

    // Hugging Face uses warm amber-gold rather than clashing neon purple
    const hfTheme = getSocialPlatformTheme('Hugging Face', 3)
    expect(hfTheme.accent.toLowerCase()).toBe('#f5b83d')

    // Unknown custom CMS platforms get a deterministic hex theme fallback
    const customA = getSocialPlatformTheme('Mastodon', 0)
    const customB = getSocialPlatformTheme('Mastodon', 0)
    expect(customA).toEqual(customB)
    expect(customA.accent).toMatch(/^#[0-9a-f]{6}$/i)
  })

  it('positions platform names in the bottom-left corner without colliding with pagination dots', () => {
    const measure = (text: string, font: string) => {
      const px = Number(/(\d+)px/.exec(font)?.[1] ?? 32)
      return text.length * px * 0.58
    }

    for (const link of socialLinks) {
      const layout = computePlatformLabelLayout(link.label, socialLinks.length, measure)
      expect(layout.text).toBe(link.label)
      expect(layout.x).toBe(44)
      expect(layout.y).toBeGreaterThan(SOCIAL_BOARD_HEIGHT - 80)
      expect(layout.y).toBeLessThan(SOCIAL_BOARD_HEIGHT - 20)
      expect(layout.fontSize).toBeGreaterThanOrEqual(24)
      expect(layout.fontSize).toBeLessThanOrEqual(34)

      const renderedWidth = measure(layout.text, layout.font)
      expect(layout.x + renderedWidth).toBeLessThanOrEqual(layout.dotsStartX - 24)
    }

    // Long custom platform names step down and clamp gracefully
    const longLayout = computePlatformLabelLayout(
      'Very Long Custom Social Network Platform Name',
      socialLinks.length,
      measure
    )
    expect(longLayout.fontSize).toBe(24)
    expect(longLayout.text.endsWith('...')).toBe(true)
    expect(measure(longLayout.text, longLayout.font)).toBeLessThanOrEqual(longLayout.maxWidth)
  })

  it('renders every platform name in the bottom-left and harmonizes active dot with platform accent', () => {
    socialLinks.forEach((link, idx) => {
      const { ctx, recorded } = createMock2DContext()
      drawSocialSlideToContext(ctx, { links: socialLinks, index: idx })

      const labelDraw = recorded.fillTextCalls.find((call) => call.text === link.label)
      expect(labelDraw).toBeDefined()
      expect(labelDraw!.x).toBe(44)
      expect(labelDraw!.y).toBeGreaterThan(SOCIAL_BOARD_HEIGHT * 0.85)
      expect(labelDraw!.textAlign).toBe('left')
      expect(labelDraw!.fillStyle).toBe('#eef2f8')

      // Active dot matches the platform's own accent (not hardcoded #39ff8b on non-Email platforms)
      const theme = getSocialPlatformTheme(link.label, idx)
      expect(recorded.fillStyles).toContain(theme.accent)
      if (link.label !== 'Email') {
        expect(recorded.fillStyles).not.toContain('#39ff8b')
      }
    })
  })

  it('handles empty socialLinks gracefully without throwing', () => {
    const { ctx, recorded } = createMock2DContext()
    expect(() => drawSocialSlideToContext(ctx, { links: [], index: 0 })).not.toThrow()
    expect(recorded.fillTextCalls).toHaveLength(0)
  })

  it('drives dirty-flag crossfade transitions and stays idle with 0 GPU uploads between slides', () => {
    vi.stubGlobal('document', {
      createElement: () => {
        const { ctx } = createMock2DContext()
        return {
          width: SOCIAL_BOARD_WIDTH,
          height: SOCIAL_BOARD_HEIGHT,
          getContext: () => ctx,
        }
      },
    })

    const renderer = createSocialBoardRenderer(socialLinks)
    expect(renderer.getActiveIndex()).toBe(0)
    expect(renderer.getActiveTheme().accent).toBe(getSocialPlatformTheme(socialLinks[0].label, 0).accent)

    // First update commits initial draw; subsequent idle updates return false
    expect(renderer.update(0)).toBe(true)
    expect(renderer.update(0.5)).toBe(false)
    expect(renderer.update(1.0)).toBe(false)

    // Advance triggers crossfade transition for SOCIAL_TRANSITION_DURATION
    renderer.advance(2.0)
    expect(renderer.getActiveIndex()).toBe(1)
    expect(renderer.getActiveTheme().accent).toBe(getSocialPlatformTheme(socialLinks[1].label, 1).accent)
    expect(renderer.update(2.1)).toBe(true)
    expect(renderer.update(2.0 + SOCIAL_TRANSITION_DURATION)).toBe(true)
    expect(renderer.update(2.0 + SOCIAL_TRANSITION_DURATION + 0.1)).toBe(false)

    // Back wraps cleanly and reduced-motion snaps immediately without mid-transition ticks
    const reducedRenderer = createSocialBoardRenderer(socialLinks, { reducedMotion: true })
    expect(reducedRenderer.update(0)).toBe(true)
    reducedRenderer.back(1.0)
    expect(reducedRenderer.getActiveIndex()).toBe(socialLinks.length - 1)
    expect(reducedRenderer.update(1.05)).toBe(true)
    expect(reducedRenderer.update(1.1)).toBe(false)
  })

  it('scales every platform icon larger than 128px while keeping safe clearance inside the medallion and Bloom-safe icon colors', () => {
    const srgbToLinear = (c: number) => {
      const n = c / 255
      return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4)
    }
    const linearLuminance = (hex: string) => {
      const { r, g, b } = hexToRgb(hex)
      return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
    }

    expect(SOCIAL_ICON_BASE_SIZE).toBeGreaterThanOrEqual(154)
    expect(SOCIAL_MEDALLION_OUTER_RADIUS).toBeGreaterThan(SOCIAL_MEDALLION_INNER_RADIUS)

    for (const [idx, link] of socialLinks.entries()) {
      const size = getSocialIconSize(link.label)
      // Visually enlarged by ~23-45% over original 128px, strictly inside 244px inner diameter
      expect(size).toBeGreaterThanOrEqual(154)
      expect(size).toBeLessThanOrEqual(SOCIAL_MEDALLION_INNER_RADIUS * 2 - 50)

      // Night screen emissive (0.70) * icon linear luminance stays cleanly below 0.72 Bloom threshold
      const theme = getSocialPlatformTheme(link.label, idx)
      expect(linearLuminance(theme.iconCore) * 0.7).toBeLessThan(0.68)
    }

    // Hugging Face SVG image preserves aspect ratio and stays centered in the medallion
    const { ctx } = createMock2DContext()
    const hfIndex = socialLinks.findIndex((l) => l.label === 'Hugging Face')
    const fakeImg = { naturalWidth: 1500, naturalHeight: 1200, width: 1500, height: 1200 } as HTMLImageElement
    drawSocialSlideToContext(ctx, { links: socialLinks, index: hfIndex, hfImage: fakeImg })
    const drawImageMock = ctx.drawImage as unknown as ReturnType<typeof vi.fn>
    expect(drawImageMock).toHaveBeenCalledTimes(1)
    const [, dx, dy, dw, dh] = drawImageMock.mock.calls[0]
    expect(dw / dh).toBeCloseTo(1500 / 1200, 4)
    expect(dx + dw / 2).toBeCloseTo(SOCIAL_BOARD_WIDTH / 2, 2)
    expect(dw).toBe(getSocialIconSize('Hugging Face'))
    expect(dy + dh / 2).toBeGreaterThan(300)
  })
})

