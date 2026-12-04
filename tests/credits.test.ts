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

  it('places Credits left and Clock right in a unified horizontal control group with 15s auto-dismiss and PetStationModal', () => {
    const overlaySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/room/RoomOverlay.tsx'),
      'utf8'
    )
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/Layout.tsx'), 'utf8')
    const expSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/three/Experience.tsx'),
      'utf8'
    )
    const bedSrc = fs.readFileSync(path.join(ROOT, 'src/components/three/pet/CatBed.tsx'), 'utf8')
    const bowlsSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/three/pet/FoodWaterStation.tsx'),
      'utf8'
    )

    // Unified horizontal control group: Credits appears before Clock in source order inside inline-flex row
    const creditsIdx = overlaySrc.indexOf('aria-label="Open 3D asset credits"')
    const clockIdx = overlaySrc.indexOf('aria-label="Open time settings"')
    expect(creditsIdx).toBeGreaterThan(-1)
    expect(clockIdx).toBeGreaterThan(creditsIdx)
    expect(overlaySrc).toContain('role="group"')
    expect(overlaySrc).toContain('inline-flex items-center gap-1 rounded-full')
    // Bottom instruction banner auto-dismisses after 15s display window and stays hidden in Free Cam
    expect(overlaySrc).toContain('HINT_AUTO_DISMISS_MS = 15_000')
    expect(overlaySrc).toContain("cameraMode !== 'free'")
    // Mobile banner sits safely below clock + credits unified control group
    expect(overlaySrc).toContain('top-[9.75rem]')

    // Modals mounted & Escape-handled in Layout
    expect(layoutSrc).toContain('<CreditsModal />')
    expect(layoutSrc).toContain('<PetInfoModal />')
    expect(layoutSrc).toContain('<PetStationModal />')
    expect(layoutSrc).toContain('creditsOpen')
    expect(layoutSrc).toContain('petPanelOpen')
    expect(layoutSrc).toContain('stationPanel')

    // Pet props implement unified 2-click focus -> modal flow
    expect(bedSrc).toContain("id=\"catBed\"")
    expect(bedSrc).toContain('isFocused && !isCameraMoving')
    expect(bowlsSrc).toContain('id="foodBowl"')
    expect(bowlsSrc).toContain('id="waterBowl"')

    // Pet 3D components wired into room scene
    expect(expSrc).toContain('<CatBed />')
    expect(expSrc).toContain('<FoodWaterStation />')
    expect(expSrc).toContain('<LivingCat />')
  })
})

