import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three-core',
              test: /[\\/]node_modules[\\/]three[\\/]/,
              includeDependenciesRecursively: false,
              priority: 30,
            },
            {
              name: 'three-postprocessing',
              test: /[\\/]node_modules[\\/](postprocessing|@react-three[\\/]postprocessing|n8ao)[\\/]/,
              includeDependenciesRecursively: false,
              priority: 25,
            },
            {
              name: 'three-fiber',
              test: /[\\/]node_modules[\\/](@react-three[\\/](fiber|drei)|three-stdlib|react-reconciler|its-fine|react-use-measure|@babel[\\/]runtime|three-mesh-bvh|meshoptimizer|fflate|troika-|camera-controls|maath|suspend-react|meshline|gsap|use-sync-external-store|zustand[\\/](esm[\\/])?traditional)/,
              includeDependenciesRecursively: false,
              priority: 20,
            },
          ],
        },
      },
    },
  },
})
