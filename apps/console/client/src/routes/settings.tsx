import { Link } from 'react-router-dom'
import { useSession } from '../lib/session'

/** Page chrome shared by every state of the Settings screen. */
function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-12 sm:py-16">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-900"
      >
        <span aria-hidden="true">←</span> Back
      </Link>
      <header className="text-center mb-8 sm:mb-10 mt-4">
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-gray-900">Settings</h1>
      </header>
      {children}
    </div>
  )
}

/**
 * The member's account. Name, picture, email and groups all live in Pocket ID — this
 * page only shows what the current session carries, so there is nothing to edit here.
 */
export function Settings() {
  const { user, isAdmin, pocketIdUrl, loading, signIn, signOut } = useSession()

  if (loading) {
    return (
      <SettingsLayout>
        <div className="card p-10 text-center text-gray-500">Loading…</div>
      </SettingsLayout>
    )
  }

  if (!user) {
    return (
      <SettingsLayout>
        <div className="card p-10 text-center">
          <p className="text-gray-600">You're not signed in.</p>
          <button onClick={signIn} className="btn-primary mt-5 px-6 py-2.5">
            Sign in
          </button>
        </div>
      </SettingsLayout>
    )
  }

  return (
    <SettingsLayout>
      <div className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-2xl font-semibold text-gray-900">Your account</h2>
          <div className="card p-6 sm:p-8">
            <div className="flex items-center gap-4">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  className="h-16 w-16 rounded-full object-cover ring-1 ring-gray-200"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-2xl text-gray-400">
                  {user.name.charAt(0).toUpperCase() || '?'}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-2xl font-semibold text-gray-900 truncate">{user.name}</h3>
                {user.email && <p className="text-sm text-gray-500 truncate">{user.email}</p>}
              </div>
            </div>

            <div className="mt-6">
              <h4 className="text-sm font-medium text-gray-700">Groups</h4>
              {user.groups.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {user.groups.map((group) => (
                    <li
                      key={group}
                      className="rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700"
                    >
                      {group}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-gray-500">You're not in any groups.</p>
              )}
            </div>
          </div>
          <p className="text-sm text-gray-500">
            Your name, picture and groups are managed by an admin. Changes show up here
            within 15 minutes.
          </p>
        </section>

        {isAdmin && pocketIdUrl && (
          <section className="space-y-3 border-t border-gray-200 pt-6">
            <h2 className="text-2xl font-semibold text-gray-900">Admin</h2>
            <p className="text-sm text-gray-500">
              Add or remove members, and choose which groups they belong to.
            </p>
            <a
              href={pocketIdUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary inline-block px-6 py-2.5"
            >
              Manage members
            </a>
          </section>
        )}

        <div className="border-t border-gray-200 pt-6">
          <button
            onClick={() => void signOut()}
            className="rounded-full px-5 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </SettingsLayout>
  )
}
