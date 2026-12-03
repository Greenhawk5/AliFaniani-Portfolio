import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  computeNextBoundaryInfo,
  formatRemainingDuration,
  getLocalTimeParts,
  isSleepWindow,
  MAX_DAY_INTERVAL_MINUTES,
  MIN_DAY_INTERVAL_MINUTES,
  PetScheduleManager,
  sampleDayIntervalMs,
} from '../src/systems/pet/PetScheduleManager'
import { pickWeightedNextActivity } from '../src/systems/pet/petLocations'

describe('PetScheduleManager & Circadian Time Engine', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('enforces sleep window strictly from 21:00 to 09:00 local time', () => {
    expect(isSleepWindow(20.99)).toBe(false)
    expect(isSleepWindow(21.0)).toBe(true)
    expect(isSleepWindow(23.5)).toBe(true)
    expect(isSleepWindow(0.0)).toBe(true)
    expect(isSleepWindow(4.25)).toBe(true)
    expect(isSleepWindow(8.999)).toBe(true)
    expect(isSleepWindow(9.0)).toBe(false)
    expect(isSleepWindow(14.5)).toBe(false)
  })

  it('extracts wall-clock parts accurately across IANA timezones and invalid fallback', () => {
    // 2026-06-15T12:30:00Z -> UTC 12:30, Asia/Tehran (+03:30) 16:00
    const utcDate = new Date('2026-06-15T12:30:00.000Z')
    const utcParts = getLocalTimeParts(utcDate, 'UTC')
    expect(utcParts.hour).toBe(12)
    expect(utcParts.minute).toBe(30)
    expect(utcParts.formattedClock).toBe('12:30')

    const tehranParts = getLocalTimeParts(utcDate, 'Asia/Tehran')
    expect(tehranParts.hour).toBe(16)
    expect(tehranParts.minute).toBe(0)
    expect(tehranParts.timeZone).toBe('Asia/Tehran')

    const fallbackParts = getLocalTimeParts(utcDate, 'Invalid/Not_A_TZ')
    expect(fallbackParts.timeZone).toBe('Local')
    expect(fallbackParts.fractionalHour).toBeGreaterThanOrEqual(0)
    expect(fallbackParts.fractionalHour).toBeLessThan(24)
  })

  it('handles midnight rollover cleanly when computing next 09:00 / 21:00 boundary', () => {
    // 23:30 UTC -> 9h30m until 09:00 wake
    const nightLate = new Date('2026-06-15T23:30:00.000Z')
    const lateInfo = computeNextBoundaryInfo(nightLate, 'UTC')
    expect(lateInfo.targetPhase).toBe('active')
    expect(lateInfo.msUntilBoundary).toBeCloseTo(9.5 * 3600_000, -3)

    // 02:00 UTC -> 7h until 09:00 wake
    const earlyMorning = new Date('2026-06-16T02:00:00.000Z')
    const morningInfo = computeNextBoundaryInfo(earlyMorning, 'UTC')
    expect(morningInfo.targetPhase).toBe('active')
    expect(morningInfo.msUntilBoundary).toBeCloseTo(7 * 3600_000, -3)

    // 14:00 UTC -> 7h until 21:00 bedtime
    const afternoon = new Date('2026-06-16T14:00:00.000Z')
    const afternoonInfo = computeNextBoundaryInfo(afternoon, 'UTC')
    expect(afternoonInfo.targetPhase).toBe('sleep')
    expect(afternoonInfo.msUntilBoundary).toBeCloseTo(7 * 3600_000, -3)
  })

  it('samples daytime activity intervals strictly between 60 and 120 minutes', () => {
    expect(sampleDayIntervalMs(() => 0)).toBe(MIN_DAY_INTERVAL_MINUTES * 60_000)
    expect(sampleDayIntervalMs(() => 0.5)).toBe(90 * 60_000)
    expect(sampleDayIntervalMs(() => 1)).toBe(MAX_DAY_INTERVAL_MINUTES * 60_000)
  })

  it('never repeats the same daytime activity back-to-back', () => {
    for (const prev of ['eat', 'drink', 'sofa', 'desk', 'rug', 'tree', 'observe'] as const) {
      for (let r = 0; r <= 0.99; r += 0.1) {
        const picked = pickWeightedNextActivity(prev, () => r)
        expect(picked).not.toBe(prev)
        expect(picked).not.toBe('sleep')
      }
    }
  })

  it('initializes asleep at 21:30, wakes smoothly at 09:00, and returns to bed at 21:00', () => {
    const startNight = new Date('2026-06-15T21:30:00.000Z')
    const manager = new PetScheduleManager({
      now: startNight,
      timeZone: 'UTC',
      randomFn: () => 0.5,
    })

    expect(manager.getSnapshot(startNight).phase).toBe('sleep')
    expect(manager.getSnapshot(startNight).activity).toBe('sleep')

    // Still sleeping before 09:00
    const beforeWake = new Date('2026-06-16T08:55:00.000Z')
    expect(manager.syncWithClock(beforeWake).changed).toBe(false)

    // Wake up transition across 09:00
    const wakeTime = new Date('2026-06-16T09:01:00.000Z')
    const wakeEv = manager.syncWithClock(wakeTime)
    expect(wakeEv.changed).toBe(true)
    expect(wakeEv.reason).toBe('wakeup')
    expect(wakeEv.phase).toBe('active')
    expect(wakeEv.activity).not.toBe('sleep')

    // Interval expiration after 95 minutes (tab visibility catch-up)
    const firstActivity = wakeEv.activity
    const afterInterval = new Date(wakeTime.getTime() + 95 * 60_000)
    const intervalEv = manager.syncWithClock(afterInterval)
    expect(intervalEv.changed).toBe(true)
    expect(intervalEv.reason).toBe('interval')
    expect(intervalEv.activity).not.toBe(firstActivity)

    // Bedtime transition at 21:00
    const bedtime = new Date('2026-06-16T21:00:05.000Z')
    const sleepEv = manager.syncWithClock(bedtime)
    expect(sleepEv.changed).toBe(true)
    expect(sleepEv.reason).toBe('bedtime')
    expect(sleepEv.phase).toBe('sleep')
    expect(sleepEv.activity).toBe('sleep')
  })

  it('refuses daytime bowl override during night sleep hours', () => {
    const night = new Date('2026-06-15T23:00:00.000Z')
    const manager = new PetScheduleManager({ now: night, timeZone: 'UTC' })
    expect(manager.overrideDaytimeActivity('eat', night)).toBe(false)

    const day = new Date('2026-06-16T12:00:00.000Z')
    const dayManager = new PetScheduleManager({ now: day, timeZone: 'UTC' })
    expect(dayManager.overrideDaytimeActivity('eat', day)).toBe(true)
    expect(dayManager.getSnapshot(day).activity).toBe('eat')
  })

  it('formats remaining durations readably for Bed UI', () => {
    expect(formatRemainingDuration(0)).toBe('0s')
    expect(formatRemainingDuration(45_000)).toBe('45s')
    expect(formatRemainingDuration(12 * 60_000 + 5000)).toBe('12m 05s')
    expect(formatRemainingDuration(3 * 3600_000 + 9 * 60_000)).toBe('3h 09m')
  })
})

