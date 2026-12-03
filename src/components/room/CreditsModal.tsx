import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { WORKSPACE_CREDITS, type CreditCategory } from '@/data/credits'
import { useUiStore } from '@/stores/uiStore'
import { CloseIcon, ExternalLinkIcon, SparkleIcon } from '@/components/ui/icons'

type FilterTab = 'all' | CreditCategory

const FILTER_TABS: ReadonlyArray<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pet', label: 'Pet & Corner' },
  { id: 'workstation', label: 'Workstation' },
  { id: 'original', label: 'Original' },
  { id: 'ui', label: 'UI Visuals' },
]

export function CreditsModal() {
  const open = useUiStore((s) => s.creditsOpen)
  const setOpen = useUiStore((s) => s.setCreditsOpen)
  const [filter, setFilter] = useState<FilterTab>('all')

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  const filteredCredits = useMemo(
    () =>
      filter === 'all'
        ? WORKSPACE_CREDITS
        : WORKSPACE_CREDITS.filter((item) => item.category === filter),
    [filter]
  )

  if (typeof document === 'undefined') return null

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
            aria-labelledby="credits-modal-title"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="relative z-10 flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-edge-2 bg-gradient-to-b from-panel via-panel/95 to-panel-2 p-5 shadow-2xl backdrop-blur-xl sm:p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 left-1/2 h-32 w-56 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl"
            />

            <div className="flex shrink-0 items-start justify-between border-b border-edge/60 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
                  <SparkleIcon className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="credits-modal-title"
                    className="font-mono text-base font-semibold text-frost"
                  >
                    3D Assets &amp; Credits
                  </h2>
                  <p className="font-mono text-[10px] tracking-wider text-accent uppercase">
                    Third-Party Licenses &amp; Attributions ({WORKSPACE_CREDITS.length})
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close credits dialog"
                className="rounded-lg border border-edge p-1.5 text-mist transition-colors hover:border-accent/40 hover:text-frost focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3.5 flex shrink-0 flex-wrap gap-1.5" role="tablist" aria-label="Filter credits by category">
              {FILTER_TABS.map((tab) => {
                const active = filter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'border-accent/50 bg-accent/15 text-accent'
                        : 'border-edge-2 bg-panel-2/50 text-mist hover:border-accent/30 hover:text-frost'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>

            <div className="mt-4 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {filteredCredits.map((credit) => (
                <article
                  key={credit.id}
                  className="rounded-xl border border-edge-2 bg-panel-2/60 p-3.5 transition-colors hover:border-edge"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-mono text-xs font-semibold text-frost">
                        {credit.title}
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-mist">
                        By <span className="text-frost/90">{credit.creator}</span>
                        {' · '}
                        <span className="text-mist/75">{credit.assetPath}</span>
                      </p>
                    </div>
                    {credit.licenseUrl ? (
                      <a
                        href={credit.licenseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent transition-colors hover:bg-accent/20"
                      >
                        {credit.license}
                        <ExternalLinkIcon className="h-2.5 w-2.5" />
                      </a>
                    ) : (
                      <span className="rounded-md border border-edge-2 bg-panel px-2 py-0.5 font-mono text-[10px] text-mist">
                        {credit.license}
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-frost/80">
                    {credit.attributionText}
                  </p>

                  {credit.modifications && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-mist">
                      <span className="font-mono text-[10px] tracking-wider text-accent/80 uppercase">
                        Modified:{' '}
                      </span>
                      {credit.modifications}
                    </p>
                  )}

                  {credit.note && (
                    <p className="mt-1.5 font-mono text-[10px] text-amber">
                      {credit.note}
                    </p>
                  )}

                  {credit.sourceUrl && (
                    <div className="mt-2 flex items-center justify-end">
                      <a
                        href={credit.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-accent transition-colors hover:underline"
                      >
                        View Original Model
                        <ExternalLinkIcon className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </article>
              ))}
            </div>

            <div className="mt-4 flex shrink-0 items-center justify-between gap-3 border-t border-edge/60 pt-3">
              <p className="text-[11px] text-mist">
                Respect original creators&apos; license terms when reusing third-party models.
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="shrink-0 rounded-lg border border-edge bg-panel-2 px-4 py-1.5 font-mono text-xs text-frost transition-colors hover:border-accent/40 hover:text-accent cursor-pointer"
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

