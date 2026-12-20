import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Sign-in lives on the host console at the domain root (/api/auth/*). In dev its
// Worker runs on :8787 — start it too (`cd apps/console && pnpm dev`). Kept as a
// constant so `pnpm new-app`'s port rewrite (which targets `target: '…'`) leaves it alone.
const CONSOLE_WORKER = 'http://localhost:8787'

// https://vite.dev/config/
// __SLUG__ is replaced with the app's slug by `pnpm new-app` at scaffold time.
export default defineConfig({
  base: '/__SLUG__/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true, // Fail if port is busy instead of incrementing
    proxy: {
      '/api/auth': {
        target: CONSOLE_WORKER,
        changeOrigin: true,
      },
      '/__SLUG__/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
        ws: true, // Enable WebSocket proxying for /api/ws
      },
    },
  },
})
