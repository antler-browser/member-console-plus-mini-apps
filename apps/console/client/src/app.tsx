import { Outlet } from 'react-router-dom'
import { Footer } from './components/Footer'
import { SessionProvider } from './lib/session'

/**
 * Host shell for the landing grid. This repo is the catch-all Worker that serves
 * the index of mini apps and signs members in for all of them (see lib/session.tsx
 * and docs/hosting-a-mini-app.md).
 */
export function App() {
  return (
    <SessionProvider>
      <div className="min-h-screen flex flex-col bg-gradient-to-br from-gradient-start to-gradient-end">
        <main className="flex-1">
          <Outlet />
        </main>
        <Footer />
      </div>
    </SessionProvider>
  )
}
