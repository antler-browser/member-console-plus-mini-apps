import { Outlet } from 'react-router-dom'
import { Footer } from './components/Footer'
import { RequireMember } from './components/RequireMember'
import { SessionProvider } from './lib/session'

/**
 * Host shell for the landing grid. This repo is the catch-all Worker that serves
 * the index of mini apps and signs members in for all of them (see lib/session.tsx
 * and docs/hosting-a-mini-app.md). The whole console is members-only: every route
 * renders behind <RequireMember>, which shows signed-out visitors a sign-in screen and
 * loads the apps a member may see (components/RequireMember.tsx).
 */
export function App() {
  return (
    <SessionProvider>
      <div className="min-h-screen flex flex-col bg-gradient-to-br from-gradient-start to-gradient-end">
        <main className="flex-1">
          <RequireMember>
            <Outlet />
          </RequireMember>
        </main>
        <Footer />
      </div>
    </SessionProvider>
  )
}
