import { pickWeightedNextActivity, type PetActivityId } from './petLocations'

export const SLEEP_START_HOUR = 21 // 21:00 local
export const WAKE_START_HOUR = 9 // 09:00 local
export const MIN_DAY_INTERVAL_MINUTES = 60
export const MAX_DAY_INTERVAL_MINUTES = 120

export type DailyPhase = 'sleep' | 'active'

export interface LocalTimeParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  fractionalHour: number
  timeZone: string
  formattedClock: string
}

export interface ScheduleSyncEvent {
  changed: boolean
  reason?: 'bedtime' | 'wakeup' | 'interval'
  phase: DailyPhase
  activity: PetActivityId
}

export interface ScheduleSnapshot {
  phase: DailyPhase
  activity: PetActivityId
  nextChangeAtMs: number
  nextBoundaryAtMs: number
  nextBoundaryTargetPhase: DailyPhase
  timeZone: string
  localTimeText: string
  remainingToChangeText: string
  remainingToBoundaryText: string
}

export function detectVisitorTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local'
  } catch {
    return 'Local'
  }
}

/** Resolves wall-clock components in an IANA timezone safely (falls back to system local getters). */
export function getLocalTimeParts(now: Date = new Date(), timeZone?: string): LocalTimeParts {
  const tz = timeZone || detectVisitorTimeZone()
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz === 'Local' ? undefined : tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
    const parts = fmt.formatToParts(now)
    const getNum = (type: Intl.DateTimeFormatPartTypes) => {
      const val = Number(parts.find((p) => p.type === type)?.value ?? 0)
      return Number.isFinite(val) ? val : 0
    }
    const rawHour = getNum('hour')
    const hour = rawHour === 24 ? 0 : rawHour
    const minute = getNum('minute')
    const second = getNum('second')
    return {
      year: getNum('year'),
      month: getNum('month'),
      day: getNum('day'),
      hour,
      minute,
      second,
      fractionalHour: hour + minute / 60 + second / 3600,
      timeZone: tz,
      formattedClock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    }
  } catch {
    const hour = now.getHours()
    const minute = now.getMinutes()
    const second = now.getSeconds()
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour,
      minute,
      second,
      fractionalHour: hour + minute / 60 + second / 3600,
      timeZone: 'Local',
      formattedClock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    }
  }
}

export function isSleepWindow(fractionalHour: number): boolean {
  const h = ((fractionalHour % 24) + 24) % 24
  return h >= SLEEP_START_HOUR || h < WAKE_START_HOUR
}

/** Returns duration in ms from `now` until the next 09:00 or 21:00 phase boundary in local time. */
export function computeNextBoundaryInfo(
  now: Date = new Date(),
  timeZone?: string
): { msUntilBoundary: number; targetPhase: DailyPhase; nextBoundaryAtMs: number } {
  const parts = getLocalTimeParts(now, timeZone)
  const sleeping = isSleepWindow(parts.fractionalHour)
  const targetHour = sleeping ? WAKE_START_HOUR : SLEEP_START_HOUR
  let hoursRemaining = targetHour - parts.fractionalHour
  if (hoursRemaining <= 0) hoursRemaining += 24
  const msUntilBoundary = Math.max(1000, Math.round(hoursRemaining * 3600_000))
  return {
    msUntilBoundary,
    targetPhase: sleeping ? 'active' : 'sleep',
    nextBoundaryAtMs: now.getTime() + msUntilBoundary,
  }
}

/** Samples next daytime transition delay strictly inside [60, 120] minutes. */
export function sampleDayIntervalMs(randomFn: () => number = Math.random): number {
  const r = Math.max(0, Math.min(1, randomFn()))
  const minutes = MIN_DAY_INTERVAL_MINUTES + r * (MAX_DAY_INTERVAL_MINUTES - MIN_DAY_INTERVAL_MINUTES)
  return Math.round(minutes * 60_000)
}

export function formatRemainingDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`
  if (mins > 0) return `${mins}m ${String(totalSec % 60).padStart(2, '0')}s`
  return `${totalSec}s`
}

/**
 * Manages daily circadian phase (21:00-09:00 sleep / 09:00-21:00 active) and
 * 60-120 minute daytime behavior intervals using absolute wall-clock timestamps
 * so tab throttling or visibility switches recover cleanly without timer drift.
 */
export class PetScheduleManager {
  private readonly timeZone?: string
  private readonly randomFn: () => number
  private phase: DailyPhase
  private activity: PetActivityId
  private nextChangeAtMs: number
  private nextBoundaryAtMs: number
  private nextBoundaryTargetPhase: DailyPhase
  private timerId: number | null = null
  private visibilityListener: (() => void) | null = null

  constructor(options?: { now?: Date; timeZone?: string; randomFn?: () => number }) {
    this.timeZone = options?.timeZone
    this.randomFn = options?.randomFn ?? Math.random

    const now = options?.now ?? new Date()
    const parts = getLocalTimeParts(now, this.timeZone)
    const boundary = computeNextBoundaryInfo(now, this.timeZone)
    this.nextBoundaryAtMs = boundary.nextBoundaryAtMs
    this.nextBoundaryTargetPhase = boundary.targetPhase

    if (isSleepWindow(parts.fractionalHour)) {
      this.phase = 'sleep'
      this.activity = 'sleep'
      this.nextChangeAtMs = boundary.nextBoundaryAtMs
    } else {
      this.phase = 'active'
      this.activity = pickWeightedNextActivity(null, this.randomFn)
      const intervalEnd = now.getTime() + sampleDayIntervalMs(this.randomFn)
      // Cap activity interval before bedtime transition if 21:00 is closer
      this.nextChangeAtMs = Math.min(intervalEnd, boundary.nextBoundaryAtMs)
    }
  }

  syncWithClock(now: Date = new Date()): ScheduleSyncEvent {
    const nowMs = now.getTime()
    const parts = getLocalTimeParts(now, this.timeZone)
    const shouldSleep = isSleepWindow(parts.fractionalHour)
    const boundary = computeNextBoundaryInfo(now, this.timeZone)
    this.nextBoundaryAtMs = boundary.nextBoundaryAtMs
    this.nextBoundaryTargetPhase = boundary.targetPhase

    if (shouldSleep && this.phase !== 'sleep') {
      this.phase = 'sleep'
      this.activity = 'sleep'
      this.nextChangeAtMs = boundary.nextBoundaryAtMs
      return { changed: true, reason: 'bedtime', phase: this.phase, activity: this.activity }
    }

    if (!shouldSleep && this.phase === 'sleep') {
      this.phase = 'active'
      this.activity = pickWeightedNextActivity('sleep', this.randomFn)
      const intervalEnd = nowMs + sampleDayIntervalMs(this.randomFn)
      this.nextChangeAtMs = Math.min(intervalEnd, boundary.nextBoundaryAtMs)
      return { changed: true, reason: 'wakeup', phase: this.phase, activity: this.activity }
    }

    if (shouldSleep) {
      this.nextChangeAtMs = boundary.nextBoundaryAtMs
      return { changed: false, phase: this.phase, activity: this.activity }
    }

    // Active window: check if interval timestamp expired (even if tab slept in background)
    if (nowMs >= this.nextChangeAtMs) {
      this.activity = pickWeightedNextActivity(this.activity, this.randomFn)
      const intervalEnd = nowMs + sampleDayIntervalMs(this.randomFn)
      this.nextChangeAtMs = Math.min(intervalEnd, boundary.nextBoundaryAtMs)
      return { changed: true, reason: 'interval', phase: this.phase, activity: this.activity }
    }

    return { changed: false, phase: this.phase, activity: this.activity }
  }

  /** Overrides daytime activity cleanly after user interaction while keeping active phase intact. */
  overrideDaytimeActivity(activity: PetActivityId, now: Date = new Date()): boolean {
    const parts = getLocalTimeParts(now, this.timeZone)
    if (isSleepWindow(parts.fractionalHour)) return false
    const boundary = computeNextBoundaryInfo(now, this.timeZone)
    this.phase = 'active'
    this.activity = activity
    this.nextChangeAtMs = Math.min(
      now.getTime() + sampleDayIntervalMs(this.randomFn),
      boundary.nextBoundaryAtMs
    )
    this.nextBoundaryAtMs = boundary.nextBoundaryAtMs
    this.nextBoundaryTargetPhase = boundary.targetPhase
    return true
  }

  getSnapshot(now: Date = new Date()): ScheduleSnapshot {
    const parts = getLocalTimeParts(now, this.timeZone)
    const nowMs = now.getTime()
    return {
      phase: this.phase,
      activity: this.activity,
      nextChangeAtMs: this.nextChangeAtMs,
      nextBoundaryAtMs: this.nextBoundaryAtMs,
      nextBoundaryTargetPhase: this.nextBoundaryTargetPhase,
      timeZone: parts.timeZone,
      localTimeText: parts.formattedClock,
      remainingToChangeText: formatRemainingDuration(this.nextChangeAtMs - nowMs),
      remainingToBoundaryText: formatRemainingDuration(this.nextBoundaryAtMs - nowMs),
    }
  }

  start(onChange: (event: ScheduleSyncEvent) => void): void {
    this.stop()
    if (typeof window === 'undefined') return

    // Lightweight 10s heartbeat; exact elapsed checking protects against browser sleep
    this.timerId = window.setInterval(() => {
      const ev = this.syncWithClock(new Date())
      if (ev.changed) onChange(ev)
    }, 10_000)

    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (document.visibilityState !== 'visible') return
        const ev = this.syncWithClock(new Date())
        if (ev.changed) onChange(ev)
      }
      document.addEventListener('visibilitychange', this.visibilityListener)
    }
  }

  stop(): void {
    if (this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener)
      this.visibilityListener = null
    }
  }
}

