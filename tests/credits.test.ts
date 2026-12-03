import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CAT_BED_CREDIT,
  CAT_MODEL_CREDIT,
  WORKSPACE_CREDITS,
} from '../src/data/credits'

const ROOT = path.resolve(__dirname, '..')

describe('Workspace Credits System & Pet Integration UI', () => {
  it('contains complete, non-empty attribution metadata for all third-party assets', () => {
    expect(WORKSPACE_CREDITS.length).toBeGreaterThanOrEqual(14)

    for (const entry of WORKSPACE_CREDITS) {
      expect(entry.id.trim().length).toBeGreaterThan(0)
      expect(entry.title.trim().length).toBeGreaterThan(0)
      expect(entry.creator.trim().length).toBeGreaterThan(0)
      expect(entry.license.trim().length).toBeGreaterThan(0)
      expect(entry.attributionText.trim().length).toBeGreaterThan(0)
      if (entry.sourceUrl) expect(entry.sourceUrl).toMatch(/^https:\/\//)
      if (entry.licenseUrl) expect(entry.licenseUrl).toMatch(/^https?:\/\//)
    }
  })

  it('includes accurate attributions for newly refined pet assets and original attributions', () => {
    expect(CAT_MODEL_CREDIT.creator).toBe('Evil_Katz')
    expect(CAT_MODEL_CREDIT.sourceUrl).toBe('https://skfb.ly/6YPwH')
    expect(CAT_BED_CREDIT.creator).toBe('dojarico')
    expect(CAT_BED_CREDIT.sourceUrl).toBe('https://skfb.ly/oLB6s')

    const petProps = WORKSPACE_CREDITS.find((c) => c.id === 'pet-props')
    expect(petProps).toBeDefined()
    expect(petProps?.creator).toBe('heathermichno')
    expect(petProps?.sourceUrl).toBe('https://skfb.ly/o7nGT')
    expect(petProps?.attributionText).toContain('Creative Commons Attribution')

    const ids = new Set(WORKSPACE_CREDITS.map((c) => c.id))
    for (const expected of [
      'chair',
      'headset',
      'jet-the-hawk',
      'keyboard',
      'mic',
      'mouse',
      'pc',
      'speaker',
      'stand',
      't-figure',
      'circleloaders',
    ]) {
      expect(ids.has(expected)).toBe(true)
    }
  })

  it('places Credits button cleanly beneath the upper-right clock pill with mobile clearance', () => {
    const overlaySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/room/RoomOverlay.tsx'),
      'utf8'
    )
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/Layout.tsx'), 'utf8')
    const expSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/three/Experience.tsx'),
      'utf8'
    )

    // Clock + Credits share a vertical flex-col stack directly under top-20 right-4 md:right-6
    expect(overlaySrc).toContain('flex-col items-center gap-1.5')
    expect(overlaySrc).toContain('aria-label="Open 3D asset credits"')
    // Mobile landscape banner sits safely below clock + credits pill stack
    expect(overlaySrc).toContain('top-[9.75rem]')

    // Modals mounted & Escape-handled in Layout
    expect(layoutSrc).toContain('<CreditsModal />')
    expect(layoutSrc).toContain('<PetInfoModal />')
    expect(layoutSrc).toContain('creditsOpen')
    expect(layoutSrc).toContain('petPanelOpen')

    // Pet 3D components wired into room scene
    expect(expSrc).toContain('<CatBed />')
    expect(expSrc).toContain('<FoodWaterStation />')
    expect(expSrc).toContain('<LivingCat />')
  })
})

