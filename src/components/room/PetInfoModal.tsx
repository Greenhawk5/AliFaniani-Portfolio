import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { CAT_BED_CREDIT, CAT_MODEL_CREDIT } from '@/data/credits'
import { CAT_PROFILE } from '@/systems/pet/petLocations'
import { usePetStore } from '@/stores/usePetStore'
import { useUiStore } from '@/stores/uiStore'
import { ClockIcon, CloseIcon, ExternalLinkIcon, SparkleIcon } from '@/components/ui/icons'

export function PetInfoModal() {
  const open = useUiStore((s) => s.petPanelOpen)
  const setOpen = useUiStore((s) => s.setPetPanelOpen)
  const setCreditsOpen = useUiStore((s) => s.setCreditsOpen)
  const snapshot = usePetStore((s) => s.snapshot)
  const actions = usePetStore((s) => s.actions)

  // Refresh remaining timers once per second only while this panel is open
  useEffect(() => {
    if (!open || !actions) return
    actions.refreshSchedule()
    const id = window.setInterval(() => {
      actions.refreshSchedule()
    }, 1000)
    return () => window.clearInterval(id)
  }, [open, actions])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  if (typeof document === 'undefined') return null

  const isSleeping = snapshot.phase === 'sleep'

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-void/80 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pet-panel-title"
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
                      id="pet-panel-title"
                      className="font-mono text-base font-semibold text-frost"
                    >
                      {snapshot.name}&apos;s Corner
                    </h2>
                    <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
                      {snapshot.statusText}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] tracking-wider text-mist uppercase">
                    {CAT_PROFILE.coat} · {CAT_PROFILE.eyes}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close cat bed details"
                className="rounded-lg border border-edge p-1.5 text-mist transition-colors hover:border-accent/40 hover:text-frost focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-edge-2 bg-panel-2/60 p-3.5">
                <span className="font-mono text-[10px] tracking-wider text-mist uppercase">
                  Current Activity
                </span>
                <p className="mt-1 font-mono text-sm font-semibold text-accent">
                  {snapshot.activityLabel}
                </p>
                <p className="mt-0.5 text-xs text-frost/80">
                  Location: <span className="text-frost">{snapshot.locationLabel}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-edge-2 bg-panel-2/60 p-3">
                  <span className="font-mono text-[10px] tracking-wider text-mist uppercase">
                    {isSleeping ? 'Wake At 09:00' : 'Next Activity'}
                  </span>
                  <p className="mt-1 font-mono text-base font-bold text-frost">
                    {snapshot.remainingToChangeText}
                  </p>
                  <span className="font-mono text-[9px] text-mist/70">
                    {isSleeping ? 'Daytime rhythm starts' : '60–120m roam cadence'}
                  </span>
                </div>

                <div className="rounded-xl border border-edge-2 bg-panel-2/60 p-3">
                  <span className="font-mono text-[10px] tracking-wider text-mist uppercase">
                    {snapshot.nextBoundaryTargetPhase === 'sleep' ? 'Sleep At 21:00' : 'Daily Cycle'}
                  </span>
                  <p className="mt-1 font-mono text-base font-bold text-cyan">
                    {snapshot.remainingToBoundaryText}
                  </p>
                  <span className="font-mono text-[9px] text-mist/70">
                    Local {snapshot.localTimeText}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-edge-2 bg-panel-2/40 px-3.5 py-2.5 font-mono text-[11px]">
                <span className="flex items-center gap-1.5 text-mist">
                  <ClockIcon className="h-3.5 w-3.5 text-accent" />
                  {snapshot.scheduleWindow}
                </span>
                <span className="truncate pl-2 text-frost/85" title={snapshot.timeZone}>
                  {snapshot.timeZone}
                </span>
              </div>

              {snapshot.lastFeedback && (
                <p className="rounded-lg border border-accent/25 bg-accent/5 px-3 py-1.5 text-center font-mono text-[11px] text-accent">
                  {snapshot.lastFeedback}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => actions?.patCat()}
                  className="flex-1 rounded-xl border border-accent/35 bg-accent/10 px-3.5 py-2 font-mono text-xs text-accent transition-colors hover:bg-accent/20 cursor-pointer"
                >
                  {isSleeping ? 'Gentle Ear Rub' : 'Pet Lumi'}
                </button>
                {!isSleeping && (
                  <button
                    type="button"
                    onClick={() => actions?.callToBowls()}
                    className="flex-1 rounded-xl border border-edge-2 bg-panel-2/80 px-3.5 py-2 font-mono text-xs text-frost transition-colors hover:border-accent/40 hover:text-accent cursor-pointer"
                  >
                    Call to Bowls
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-edge-2 bg-panel-2/40 p-3 text-[11px] text-mist">
                <p className="font-mono text-[10px] tracking-wider text-accent uppercase">
                  Model &amp; Bed Attribution
                </p>
                <p className="mt-1 leading-relaxed text-frost/80">
                  Bed:{' '}
                  <a
                    href={CAT_BED_CREDIT.sourceUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-accent hover:underline"
                  >
                    {CAT_BED_CREDIT.title}
                    <ExternalLinkIcon className="h-2.5 w-2.5" />
                  </a>{' '}
                  by {CAT_BED_CREDIT.creator} ({CAT_BED_CREDIT.license}) · Dark charcoal &amp; sage
                  material refinement.
                </p>
                <p className="mt-1 leading-relaxed text-frost/80">
                  Cat:{' '}
                  <a
                    href={CAT_MODEL_CREDIT.sourceUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-accent hover:underline"
                  >
                    {CAT_MODEL_CREDIT.title}
                    <ExternalLinkIcon className="h-2.5 w-2.5" />
                  </a>{' '}
                  by {CAT_MODEL_CREDIT.creator} ({CAT_MODEL_CREDIT.license}).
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
                onClick={() => setOpen(false)}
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

