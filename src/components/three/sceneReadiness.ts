/**
 * Determines whether the 3D scene's DefaultLoadingManager state indicates
 * readiness once <Experience /> has committed past Suspense.
 *
 * Handles both:
 *  - Cold network loads (`!active && progress >= 100`)
 *  - Cached re-entries where all GLBs resolved synchronously from
 *    suspend-react cache (`!active && total === 0`)
 */
export function isSceneProgressComplete(active: boolean, progress: number, total: number): boolean {
  return !active && (progress >= 100 || total === 0)
}

