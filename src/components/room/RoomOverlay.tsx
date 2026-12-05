import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useUiStore, type FocusTarget } from '@/stores/uiStore'
import { useTimeStore } from '@/stores/timeStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { usePetStore } from '@/stores/usePetStore'
import { useClockText } from '@/hooks/useClockText'
import { timeOfDayLabel } from '@/lib/timeController'
import { useIsTouch } from '@/hooks/useMediaQuery'
import { VirtualJoystick } from './VirtualJoystick'
import {
  ClockIcon,
  CloseIcon,
  SparkleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@/components/ui/icons'

export const HINT_AUTO_DISMISS_MS = 15_000
const HINT_REVEAL_DELAY_SEC = 2.6

const FOCUS_TITLES: Record<string, string> = {
  monitor: 'Workstation Monitor',
  clock: 'Digital Wall Clock',
  shelf: 'Display Shelf',
  projectBoard: 'Project Board',
  socialBoard: 'Social Board',
  visitorCounter: 'Visitor Statistics',
  catBed: "Lumi's Bed",
  foodBowl: 'Feeding Station',
  waterBowl: 'Water Dispenser',
}

const BOARD_NAV_TARGETS: ReadonlySet<FocusTarget> = new Set(['projectBoard', 'socialBoard'])

export function RoomOverlay() {
  const [deviceNoteVisible, setDeviceNoteVisible] = useState(true)
  const hintVisible = useUiStore((s) => s.hintVisible)
  const sceneReady = useUiStore((s) => s.sceneReady)
  const dismissHint = useUiStore((s) => s.dismissHint)
  const hoveredLabel = useUiStore((s) => s.hoveredLabel)
  const focus = useUiStore((s) => s.focus)
  const setFocus = useUiStore((s) => s.setFocus)
  const sendBoardNav = useUiStore((s) => s.sendBoardNav)
  const toggleSettings = useUiStore((s) => s.toggleSettings)
  const toggleCredits = useUiStore((s) => s.toggleCredits)
  const petFeedback = usePetStore((s) => s.snapshot.lastFeedback)

  const timeMode = useTimeStore((s) => s.mode)
  const simulationHours = useTimeStore((s) => s.simulationHours)
  const setSimulationHours = useTimeStore((s) => s.setSimulationHours)
  const setMode = useTimeStore((s) => s.setMode)
  const { clock } = useClockText()
  const timezoneMode = useSettingsStore((s) => s.timezoneMode)
  const cameraMode = useSettingsStore((s) => s.cameraMode)
  const setCameraMode = useSettingsStore((s) => s.setCameraMode)
  const isTouch = useIsTouch()
  const verb = isTouch ? 'Tap' : 'click'

  const canDisplayHint =
    hintVisible &&
    sceneReady &&
    !focus &&
    timeMode !== 'simulation' &&
    cameraMode !== 'free'

  // Start a single non-restarting 15s countdown only once the room hint is actually visible
  useEffect(() => {
    if (!canDisplayHint) return
    const timerId = window.setTimeout(
      () => {
        useUiStore.getState().dismissHint()
      },
      HINT_REVEAL_DELAY_SEC * 1000 + HINT_AUTO_DISMISS_MS
    )
    return () => window.clearTimeout(timerId)
  }, [canDisplayHint])

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <AnimatePresence>
        {deviceNoteVisible && (
          <motion.div
            key="device-note"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 1.2, duration: 0.6 } }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute top-[9.75rem] left-1/2 flex w-[min(92vw,24rem)] -translate-x-1/2 items-center justify-center gap-2.5 rounded-2xl border border-edge-2 bg-panel/80 px-3 py-2.5 backdrop-blur-md md:hidden"
          >
            <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
            <p className="min-w-0 flex-1 text-center text-xs leading-relaxed text-frost/90">
              Rotate your phone or tablet to{' '}
              <span className="text-accent">landscape mode</span> for a better 3D room experience.
            </p>
            <button
              onClick={() => setDeviceNoteVisible(false)}
              aria-label="Dismiss device note"
              className="pointer-events-auto relative shrink-0 rounded-full p-1 text-mist transition-colors hover:text-frost cursor-pointer before:absolute before:-inset-2.5 before:rounded-full before:content-['']"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {canDisplayHint && (
          <motion.div
            key="hint"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0, transition: { delay: HINT_REVEAL_DELAY_SEC, duration: 0.6 } }}
            exit={{ opacity: 0, y: 10, transition: { duration: 0.4 } }}
            className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 flex max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-edge-2 bg-panel/80 py-2 pr-2.5 pl-4 backdrop-blur-md sm:rounded-full"
          >
            <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
            <p className="text-xs leading-relaxed text-frost/90">
              Explore the room — {verb} the <span className="text-accent">board</span>,{' '}
              <span className="text-accent">monitor</span>, <span className="text-accent">clock</span>{' '}
              or <span className="text-accent">PC</span>
            </p>
            <button
              onClick={dismissHint}
              aria-label="Dismiss hint"
              className="pointer-events-auto relative ml-1 rounded-full p-1 text-mist transition-colors hover:text-frost cursor-pointer before:absolute before:-inset-2.5 before:rounded-full before:content-['']"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(hoveredLabel || petFeedback) && !focus && (
          <motion.div
            key={hoveredLabel ? 'hover-label' : 'pet-feedback'}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.18 }}
            className="absolute bottom-20 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-accent/30 bg-void/80 px-3.5 py-1.5 font-mono text-[11px] tracking-wider text-accent backdrop-blur-sm"
          >
            {hoveredLabel ?? petFeedback}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {focus && (
          <motion.div
            key="focus-bar"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="pointer-events-auto absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-edge-2 bg-panel/85 py-2 pr-1.5 pl-4 backdrop-blur-md sm:gap-3 sm:pr-2 sm:pl-5"
          >
            <p className="text-xs whitespace-nowrap text-frost/90">
              <span className="font-mono text-accent">{FOCUS_TITLES[focus] ?? focus}</span>
              <span className="ml-2 hidden text-mist sm:inline">press ESC to exit</span>
            </p>
            {BOARD_NAV_TARGETS.has(focus) && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => sendBoardNav(focus, -1)}
                  aria-label="Previous slide"
                  className="relative rounded-full border border-edge-2 p-1.5 text-frost transition-colors hover:border-accent/50 hover:text-accent cursor-pointer before:absolute before:-inset-2 before:rounded-full before:content-['']"
                >
                  <ChevronLeftIcon className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => sendBoardNav(focus, 1)}
                  aria-label="Next slide"
                  className="relative rounded-full border border-edge-2 p-1.5 text-frost transition-colors hover:border-accent/50 hover:text-accent cursor-pointer before:absolute before:-inset-2 before:rounded-full before:content-['']"
                >
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <button
              onClick={() => setFocus(null)}
              className="flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-void transition-colors hover:bg-[#5cffa2] cursor-pointer"
            >
              <ChevronLeftIcon className="h-3.5 w-3.5" />
              Back to room
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {cameraMode === 'free' && (
          <>
            {isTouch && (
              <VirtualJoystick className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))]" />
            )}
            <motion.div
              key="freecam-bar"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="pointer-events-auto absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))] sm:left-1/2 sm:right-auto sm:-translate-x-1/2 flex items-center gap-2.5 rounded-full border border-edge-2 bg-panel/85 py-1.5 pr-1.5 pl-4 backdrop-blur-md shadow-2xl"
            >
              <p className="text-xs font-mono text-accent whitespace-nowrap">Free Cam</p>
              <button
                onClick={() => setCameraMode('default')}
                className="flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-void transition-colors hover:bg-[#5cffa2] cursor-pointer"
              >
                <ChevronLeftIcon className="h-3.5 w-3.5" />
                Exit Free Cam
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <div
        role="group"
        aria-label="Room utilities and time"
        className="pointer-events-none absolute top-20 right-4 md:right-6"
      >
        <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-edge-2/90 bg-panel/80 p-1 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)] backdrop-blur-md">
          <button
            type="button"
            onClick={toggleSettings}
            className="inline-flex items-center gap-2 rounded-full border border-edge/70 bg-abyss/65 px-3 py-1.5 transition-colors hover:border-accent/40 hover:bg-panel-2/90 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            aria-label="Open time settings"
          >
            <ClockIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="font-mono text-xs font-medium tracking-tight text-frost tabular-nums">
              {clock}
            </span>
            <span className="font-mono text-[9px] tracking-[0.16em] text-mist/90 uppercase">
              {timeMode === 'simulation' ? timeOfDayLabel(simulationHours) : timezoneMode}
            </span>
          </button>

          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-edge-2/80" />

          <button
            type="button"
            onClick={toggleCredits}
            className="group inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-mist uppercase transition-colors hover:bg-panel-2/85 hover:text-frost active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            aria-label="Open 3D asset credits"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-accent/65 transition-all group-hover:bg-accent group-hover:shadow-[0_0_8px_rgba(57,255,139,0.75)]"
            />
            <span>Credits</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {timeMode === 'simulation' && !focus && (
          <motion.div
            key="sim-bar"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.2 } }}
            exit={{ opacity: 0, y: 20 }}
            className="pointer-events-auto absolute bottom-16 left-1/2 flex w-[min(92vw,430px)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-edge-2 bg-panel/85 px-4 py-3 backdrop-blur-md"
          >
            <span className="font-mono text-xs text-accent">{clock}</span>
            <input
              type="range"
              min={0}
              max={23.99}
              step={0.05}
              value={simulationHours}
              aria-label="Time of day slider"
              onChange={(e) => setSimulationHours(Number(e.target.value))}
              className="time-slider flex-1"
            />
            <button
              onClick={() => setMode('live')}
              className="relative rounded-full border border-accent/40 px-2.5 py-1.5 font-mono text-[9px] tracking-widest text-accent uppercase transition-colors hover:bg-accent/10 cursor-pointer before:absolute before:-inset-1.5 before:rounded-full before:content-['']"
            >
              Live
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
