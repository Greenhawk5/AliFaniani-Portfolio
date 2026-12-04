import { create } from 'zustand'

export type FocusTarget =
  | 'monitor'
  | 'clock'
  | 'shelf'
  | 'projectBoard'
  | 'socialBoard'
  | 'visitorCounter'
  | 'catBed'
  | 'foodBowl'
  | 'waterBowl'

export interface BoardNavSignal {
  target: FocusTarget
  dir: 1 | -1
  nonce: number
}

export type StationPanelKind = 'foodBowl' | 'waterBowl' | null

interface UiState {
  settingsOpen: boolean
  visitorStatsOpen: boolean
  creditsOpen: boolean
  petPanelOpen: boolean
  stationPanel: StationPanelKind
  focus: FocusTarget | null
  isCameraMoving: boolean
  boardNav: BoardNavSignal | null
  sendBoardNav: (target: FocusTarget, dir: 1 | -1) => void
  hoveredLabel: string | null
  hintVisible: boolean
  sceneReady: boolean
  rgbEnabled: boolean
  lampOn: boolean
  signOn: boolean
  keyboardHue: number
  setSettingsOpen: (open: boolean) => void
  toggleSettings: () => void
  setVisitorStatsOpen: (open: boolean) => void
  toggleVisitorStats: () => void
  setCreditsOpen: (open: boolean) => void
  toggleCredits: () => void
  setPetPanelOpen: (open: boolean) => void
  togglePetPanel: () => void
  setStationPanel: (panel: StationPanelKind) => void
  setFocus: (focus: FocusTarget | null) => void
  setIsCameraMoving: (isCameraMoving: boolean) => void
  setHoveredLabel: (label: string | null) => void
  dismissHint: () => void
  setSceneReady: (ready: boolean) => void
  toggleRgb: () => void
  toggleLamp: () => void
  toggleSign: () => void
  cycleKeyboard: () => void
}

export const useUiStore = create<UiState>((set) => ({
  settingsOpen: false,
  visitorStatsOpen: false,
  creditsOpen: false,
  petPanelOpen: false,
  stationPanel: null,
  focus: null,
  isCameraMoving: false,
  boardNav: null,
  sendBoardNav: (target, dir) =>
    set((s) => ({ boardNav: { target, dir, nonce: (s.boardNav?.nonce ?? 0) + 1 } })),
  hoveredLabel: null,
  hintVisible: true,
  sceneReady: false,
  rgbEnabled: true,
  lampOn: true,
  signOn: true,
  keyboardHue: 0.36,
  setSettingsOpen: (settingsOpen) =>
    set(settingsOpen ? { settingsOpen: true, creditsOpen: false, petPanelOpen: false, visitorStatsOpen: false, stationPanel: null } : { settingsOpen: false }),
  toggleSettings: () =>
    set((s) => {
      const next = !s.settingsOpen
      return next
        ? { settingsOpen: true, creditsOpen: false, petPanelOpen: false, visitorStatsOpen: false, stationPanel: null }
        : { settingsOpen: false }
    }),
  setVisitorStatsOpen: (visitorStatsOpen) =>
    set(visitorStatsOpen ? { visitorStatsOpen: true, creditsOpen: false, petPanelOpen: false, settingsOpen: false, stationPanel: null } : { visitorStatsOpen: false }),
  toggleVisitorStats: () =>
    set((s) => {
      const next = !s.visitorStatsOpen
      return next
        ? { visitorStatsOpen: true, creditsOpen: false, petPanelOpen: false, settingsOpen: false, stationPanel: null }
        : { visitorStatsOpen: false }
    }),
  setCreditsOpen: (creditsOpen) =>
    set(creditsOpen ? { creditsOpen: true, petPanelOpen: false, settingsOpen: false, visitorStatsOpen: false, stationPanel: null } : { creditsOpen: false }),
  toggleCredits: () =>
    set((s) => {
      const next = !s.creditsOpen
      return next
        ? { creditsOpen: true, petPanelOpen: false, settingsOpen: false, visitorStatsOpen: false, stationPanel: null }
        : { creditsOpen: false }
    }),
  setPetPanelOpen: (petPanelOpen) =>
    set(petPanelOpen ? { petPanelOpen: true, creditsOpen: false, settingsOpen: false, visitorStatsOpen: false, stationPanel: null } : { petPanelOpen: false }),
  togglePetPanel: () =>
    set((s) => {
      const next = !s.petPanelOpen
      return next
        ? { petPanelOpen: true, creditsOpen: false, settingsOpen: false, visitorStatsOpen: false, stationPanel: null }
        : { petPanelOpen: false }
    }),
  setStationPanel: (stationPanel) =>
    set(stationPanel ? { stationPanel, creditsOpen: false, petPanelOpen: false, settingsOpen: false, visitorStatsOpen: false } : { stationPanel: null }),
  setFocus: (focus) => set({ focus }),
  setIsCameraMoving: (isCameraMoving) => set({ isCameraMoving }),
  setHoveredLabel: (hoveredLabel) => set({ hoveredLabel }),
  dismissHint: () => set({ hintVisible: false }),
  setSceneReady: (sceneReady) => set({ sceneReady }),
  toggleRgb: () => set((s) => ({ rgbEnabled: !s.rgbEnabled })),
  toggleLamp: () => set((s) => ({ lampOn: !s.lampOn })),
  toggleSign: () => set((s) => ({ signOn: !s.signOn })),
  cycleKeyboard: () => set((s) => ({ keyboardHue: (s.keyboardHue + 0.61) % 1 })),
}))
