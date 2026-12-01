import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/index.css'
import {
  canAttemptReloadRecovery,
  isManagedChunkLoadActive,
  markReloadRecoveryAttempted,
  recoverFromChunkFailure,
  stripDeployRefreshParam,
} from './app/lazyWithRecovery'

stripDeployRefreshParam()

// Let loadWithChunkRetry handle in-memory retries first for managed lazy imports.
// Only trigger direct preload recovery for unmanaged Vite module preload errors.
window.addEventListener('vite:preloadError', (event) => {
  if (isManagedChunkLoadActive()) return
  if (canAttemptReloadRecovery()) {
    event.preventDefault()
    markReloadRecoveryAttempted()
    recoverFromChunkFailure()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
