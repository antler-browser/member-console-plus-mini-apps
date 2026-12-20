import { Link } from 'react-router-dom'
import { cardForApp, settingsCard, type AppCard } from '../lib/appCards'
import { useAccess } from '../components/RequireMember'
import { useSession } from '../lib/session'

/** Card classes shared by external (cross-document) and internal (host route) links. */
const cardClasses =
  'card group block h-full p-6 transition-all hover:-translate-y-1 hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary'

export function Home() {
  // Only reachable by signed-in members (the shell's <RequireMember> gate). The grid
  // shows the apps the server says this member may use — there is no client-side list.
  const { apps } = useAccess()
  const { user, isAdmin } = useSession()

  // Settings is always appended so every member can reach their account.
  const gridApps: AppCard[] = [...apps.map(cardForApp), settingsCard]

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-12 sm:py-16">
      <header className="text-center mb-10 sm:mb-14">
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-gray-900">
          Welcome to Console And Mini Apps Template
        </h1>
        {user && <p className="mt-4 text-gray-600">Signed in as {user.name}</p>}
      </header>

      {apps.length === 0 && (
        <div className="card p-10 text-center text-gray-500 mb-5">
          {isAdmin ? (
            <>
              <p className="text-lg font-semibold text-gray-700">No mini apps yet</p>
              <p className="mt-2 text-sm">
                Scaffold one with <code className="font-mono">pnpm new-app &lt;slug&gt;</code>,
                then edit its card in <code className="font-mono">apps/console/mini-apps.json</code>{' '}
                — see <code className="font-mono">docs/hosting-a-mini-app.md</code>.
              </p>
            </>
          ) : (
            <>
              <p className="text-lg font-semibold text-gray-700">No apps for you yet</p>
              <p className="mt-2 text-sm">
                Ask an admin to add you to a group that can use one. Changes show up within
                15 minutes.
              </p>
            </>
          )}
        </div>
      )}

      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {gridApps.map((app) => (
          <li key={app.slug}>
            {/* Internal cards (e.g. Settings) are host routes → client-side Link.
                External cards are separate Workers/documents → real anchor so the
                browser does a full navigation. */}
            {app.internal ? (
              <Link to={app.path} className={cardClasses}>
                <CardBody app={app} />
              </Link>
            ) : (
              <a href={app.path} className={cardClasses}>
                <CardBody app={app} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Shared inner markup for both internal and external app cards. */
function CardBody({ app }: { app: AppCard }) {
  return (
    <>
      <div
        className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${app.accent} text-3xl shadow-sm`}
      >
        <span aria-hidden="true">{app.icon}</span>
      </div>
      <h2 className="text-xl font-semibold text-gray-900 group-hover:text-primary">
        {app.name}
      </h2>
      <p className="mt-1 text-sm text-gray-500">{app.description}</p>
    </>
  )
}
