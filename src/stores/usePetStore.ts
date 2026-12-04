import { create } from 'zustand'
import {
  CAT_PROFILE,
  PET_ACTIVITIES,
  type PetActivityId,
} from '@/systems/pet/petLocations'
import type { DailyPhase, ScheduleSnapshot } from '@/systems/pet/PetScheduleManager'
import type { PetLocomotionMode } from '@/systems/pet/PetStateMachine'

export interface PetUiSnapshot {
  name: string
  statusText: string
  activityLabel: string
  locationLabel: string
  activityId: PetActivityId
  phase: DailyPhase
  isMoving: boolean
  scheduleWindow: string
  timeZone: string
  localTimeText: string
  remainingToChangeText: string
  remainingToBoundaryText: string
  nextBoundaryTargetPhase: DailyPhase
  lastFeedback: string | null
}

interface PetControllerActions {
  patCat: () => void
  callToBowls: () => void
  callToActivity: (activity: PetActivityId) => void
  refreshSchedule: () => ScheduleSnapshot | null
}

interface PetStoreState {
  snapshot: PetUiSnapshot
  actions: PetControllerActions | null
  setSnapshot: (snapshot: PetUiSnapshot) => void
  setFeedback: (message: string | null) => void
  registerActions: (actions: PetControllerActions | null) => void
}

const DEFAULT_ACTIVITY = PET_ACTIVITIES.sofa

export const usePetStore = create<PetStoreState>((set) => ({
  snapshot: {
    name: CAT_PROFILE.name,
    statusText: DEFAULT_ACTIVITY.statusText,
    activityLabel: DEFAULT_ACTIVITY.label,
    locationLabel: DEFAULT_ACTIVITY.locationLabel,
    activityId: DEFAULT_ACTIVITY.id,
    phase: 'active',
    isMoving: false,
    scheduleWindow: `${CAT_PROFILE.activeWindow} Active · ${CAT_PROFILE.sleepWindow} Sleep`,
    timeZone: 'Local',
    localTimeText: '--:--',
    remainingToChangeText: '--',
    remainingToBoundaryText: '--',
    nextBoundaryTargetPhase: 'sleep',
    lastFeedback: null,
  },
  actions: null,
  setSnapshot: (snapshot) => set({ snapshot }),
  setFeedback: (lastFeedback) =>
    set((state) => ({ snapshot: { ...state.snapshot, lastFeedback } })),
  registerActions: (actions) => set({ actions }),
}))

export function buildPetUiSnapshot(
  schedule: ScheduleSnapshot,
  activityId: PetActivityId,
  mode: PetLocomotionMode,
  lastFeedback: string | null
): PetUiSnapshot {
  const spec = PET_ACTIVITIES[activityId]
  const isMoving = mode === 'walking' || mode === 'hopping'
  const movingVerb = mode === 'hopping' ? 'Jumping to' : 'Walking to'
  return {
    name: CAT_PROFILE.name,
    statusText: isMoving ? 'Active' : spec.statusText,
    activityLabel: isMoving ? `${movingVerb} ${spec.locationLabel}` : spec.label,
    locationLabel: spec.locationLabel,
    activityId,
    phase: schedule.phase,
    isMoving,
    scheduleWindow:
      schedule.phase === 'sleep'
        ? `Sleep Hours (${CAT_PROFILE.sleepWindow})`
        : `Active Hours (${CAT_PROFILE.activeWindow})`,
    timeZone: schedule.timeZone,
    localTimeText: schedule.localTimeText,
    remainingToChangeText: schedule.remainingToChangeText,
    remainingToBoundaryText: schedule.remainingToBoundaryText,
    nextBoundaryTargetPhase: schedule.nextBoundaryTargetPhase,
    lastFeedback,
  }
}

