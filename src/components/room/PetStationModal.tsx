import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { PET_PROPS_CREDIT } from '@/data/credits'
import { CAT_PROFILE } from '@/systems/pet/petLocations'
import { usePetStore } from '@/stores/usePetStore'
import { useUiStore, type StationPanelKind } from '@/stores/uiStore'
import { CloseIcon, ExternalLinkIcon, SparkleIcon } from '@/components/ui/icons'

interface StationCopy {
  title: string
  subtitle: string
  badge: string
  description: string
  actionLabel: string
  sleepingNote: string
  targetActivity: 'eat' | 'drink'
}

const STATION_CONTENT: Record<Exclude<StationPanelKind, null>, StationCopy> = {
  foodBowl: {
    title: 'Feeding Station',
    subtitle: `${CAT_PROFILE.name}'s Twin Kibble Bowls`,
    badge: 'Dry Kibble',
    description:
      'Raised bamboo-and-steel twin feeding bowls near the lounge corner. During active daytime hours Lumi trots over between naps and desk visits to crunch kibble.',
    actionLabel: 'Call Lumi to Eat',
    sleepingNote: 'Quiet sleeping hours — Lumi will eat during daytime hours.',
    targetActivity: 'eat',
  },
  waterBowl: {
    title: 'Water Dispenser',
    subtitle: `${CAT_PROFILE.name}'s Hydration Bowl`,
    badge: 'Fresh Water',
    description:
      'Gravity-fed ceramic-and-slate water dispenser keeping cool water topped up alongside the feeding tray.',
    actionLabel: 'Call Lumi to Drink',
    sleepingNote: 'Quiet sleeping hours — Lumi is resting in her bed right now.',
    targetActivity: 'drink',
  },
}

/**
 * Contextual inspection dialog for Lumi's feeding station and water dispenser,
 * opened on the second click after the camera frames either prop.
 */
export function PetStationModal() {
  const stationPanel = useUiStore((s) => s.stationPanel)
  const setStationPanel = useUiStore((s) => s.setStationPanel)
  const setCreditsOpen = useUiStore((s) => s.setCreditsOpen)
  const snapshot = usePetStore((s) => s.snapshot)
  const actions = usePetStore((s) => s.actions)

  useEffect(() => {
    if (!stationPanel) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStationPanel(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stationPanel, setStationPanel])

  if (typeof document === 'undefined') return null

  const copy = stationPanel ? STATION_CONTENT[stationPanel] : null
  const isSleeping = snapshot.phase === 'sleep'

  return createPortal(
    <AnimatePresence>
      {stationPanel && copy && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setStationPanel(null)}
            aria-hidden="true"
            className="fixed inset-0 bg-void/80 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pet-station-title"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="relative z-10 max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-edge-2 bg-gradient-to-b from-panel via-panel/95 to-panel-2 p-5 shadow-2xl backdrop-blur-xl sm:p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 left-1/2 h-32 w-48 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl"
            />

            <div className="flex items-start justify-between border-b border-edge/60 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
                  <SparkleIcon className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2
                      id="pet-station-title"
                      className="font-mono text-base font-semibold text-frost"
                    >
                      {copy.title}
                    </h2>
                    <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
                      {copy.badge}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] tracking-wider text-mist uppercase">
                    {copy.subtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setStationPanel(null)}
                aria-label="Close pet station details"
                className="rounded-lg border border-edge p-1.5 text-mist transition-colors hover:border-accent/40 hover:text-frost focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <p className="leading-relaxed text-frost/85">{copy.description}</p>

              <div className="flex items-center justify-between rounded-xl border border-edge-2 bg-panel-2/60 px-3 py-2 text-xs">
                <span className="font-mono text-[11px] text-mist uppercase">
                  Lumi Current Status
                </span>
                <span className="font-mono text-xs font-medium text-accent">
                  {snapshot.activityLabel}
                </span>
              </div>

              {isSleeping && (
                <p className="rounded-lg border border-edge bg-panel-2/50 px-3 py-2 font-mono text-[11px] text-mist">
                  {copy.sleepingNote}
                </p>
              )}

              {snapshot.lastFeedback && (
                <p className="rounded-lg border border-accent/25 bg-accent/5 px-3 py-1.5 text-center font-mono text-[11px] text-accent">
                  {snapshot.lastFeedback}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    actions?.callToActivity(copy.targetActivity)
                  }}
                  className="flex-1 rounded-xl border border-accent/35 bg-accent/15 px-3.5 py-2 font-mono text-xs text-accent transition-colors hover:bg-accent/25 cursor-pointer"
                >
                  {copy.actionLabel}
                </button>
              </div>

              <div className="rounded-xl border border-edge-2 bg-panel-2/40 p-3 text-[11px] text-mist">
                <p className="font-mono text-[10px] tracking-wider text-accent uppercase">
                  Asset Attribution
                </p>
                <p className="mt-1 leading-relaxed text-frost/80">
                  Prop:{' '}
                  <a
                    href={PET_PROPS_CREDIT.sourceUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-accent hover:underline"
                  >
                    {PET_PROPS_CREDIT.title}
                    <ExternalLinkIcon className="h-2.5 w-2.5" />
                  </a>{' '}
                  by {PET_PROPS_CREDIT.creator} ({PET_PROPS_CREDIT.license}).
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-edge/60 pt-3">
              <button
                type="button"
                onClick={() => setCreditsOpen(true)}
                className="font-mono text-[11px] text-accent transition-colors hover:underline cursor-pointer"
              >
                All Asset Credits &rarr;
              </button>
              <button
                type="button"
                onClick={() => setStationPanel(null)}
                className="rounded-lg border border-edge bg-panel-2 px-4 py-1.5 font-mono text-xs text-frost transition-colors hover:border-accent/40 hover:text-accent cursor-pointer"
              >
                Close
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  )
}
