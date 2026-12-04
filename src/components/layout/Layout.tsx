import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Navbar } from './Navbar'
import { Footer } from './Footer'
import { BackToTop } from './BackToTop'
import { SettingsPanel } from './SettingsPanel'
import { VisitorStatsModal } from '@/components/room/VisitorStatsModal'
import { CreditsModal } from '@/components/room/CreditsModal'
import { PetInfoModal } from '@/components/room/PetInfoModal'
import { PetStationModal } from '@/components/room/PetStationModal'
import { useUiStore } from '@/stores/uiStore'
import { useAnalyticsTracker } from '@/hooks/useAnalyticsTracker'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [pathname])
  return null
}

function EscapeHandler() {
  const focus = useUiStore((s) => s.focus)
  const setFocus = useUiStore((s) => s.setFocus)
  const settingsOpen = useUiStore((s) => s.settingsOpen)
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen)
  const visitorStatsOpen = useUiStore((s) => s.visitorStatsOpen)
  const setVisitorStatsOpen = useUiStore((s) => s.setVisitorStatsOpen)
  const creditsOpen = useUiStore((s) => s.creditsOpen)
  const setCreditsOpen = useUiStore((s) => s.setCreditsOpen)
  const petPanelOpen = useUiStore((s) => s.petPanelOpen)
  const setPetPanelOpen = useUiStore((s) => s.setPetPanelOpen)
  const stationPanel = useUiStore((s) => s.stationPanel)
  const setStationPanel = useUiStore((s) => s.setStationPanel)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (creditsOpen) setCreditsOpen(false)
      else if (petPanelOpen) setPetPanelOpen(false)
      else if (stationPanel) setStationPanel(null)
      else if (visitorStatsOpen) setVisitorStatsOpen(false)
      else if (settingsOpen) setSettingsOpen(false)
      else if (focus) setFocus(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    focus,
    setFocus,
    settingsOpen,
    setSettingsOpen,
    visitorStatsOpen,
    setVisitorStatsOpen,
    creditsOpen,
    setCreditsOpen,
    petPanelOpen,
    setPetPanelOpen,
    stationPanel,
    setStationPanel,
  ])
  return null
}

export function Layout() {
  const { pathname } = useLocation()
  useAnalyticsTracker()
  // The landing page (/) uses its own minimal composition — no global navbar.
  // The room (/room) is a full-screen 3D experience — no footer/back-to-top.
  const isLanding = pathname === '/'
  const isRoom = pathname === '/room'
  const setFocus = useUiStore((s) => s.setFocus)
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen)
  const setVisitorStatsOpen = useUiStore((s) => s.setVisitorStatsOpen)
  const setCreditsOpen = useUiStore((s) => s.setCreditsOpen)
  const setPetPanelOpen = useUiStore((s) => s.setPetPanelOpen)
  const setStationPanel = useUiStore((s) => s.setStationPanel)

  useEffect(() => {
    setFocus(null)
    // Never carry an open modal or settings dialog across a route change
    setSettingsOpen(false)
    setVisitorStatsOpen(false)
    setCreditsOpen(false)
    setPetPanelOpen(false)
    setStationPanel(null)
  }, [
    pathname,
    setFocus,
    setSettingsOpen,
    setVisitorStatsOpen,
    setCreditsOpen,
    setPetPanelOpen,
    setStationPanel,
  ])

  return (
    <div className="flex min-h-dvh flex-col">
      <ScrollToTop />
      <EscapeHandler />
      {!isLanding && <Navbar />}
      <main className="flex-1">
        <Outlet />
      </main>
      {!isLanding && !isRoom && <Footer />}
      {!isLanding && !isRoom && <BackToTop />}
      <SettingsPanel />
      <VisitorStatsModal />
      <CreditsModal />
      <PetInfoModal />
      <PetStationModal />
    </div>
  )
}
