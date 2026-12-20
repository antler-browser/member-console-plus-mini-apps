import { useSession } from '../hooks/useSession'
import { AdminSection } from '../components/AdminSection'
import { Avatar } from '../components/Avatar'

export function Home() {
  const { user, signedIn, forbidden, join, signIn, signOut } = useSession()

  // Signed in, but not in the group this app requires (REQUIRED_GROUP).
  if (forbidden) {
    return (
      <div className="w-full max-w-md mx-auto card p-6 text-center">
        <h1 className="text-2xl font-bold text-gray-900">No access</h1>
        <p className="text-gray-600 mt-2">
          You're signed in, but you don't have access to this app. Ask an admin to add you.
        </p>
        <button
          onClick={() => void signOut()}
          className="mt-6 text-sm font-semibold text-gray-500 hover:text-gray-900"
        >
          Sign out
        </button>
      </div>
    )
  }

  if (!signedIn) {
    return (
      <div className="w-full max-w-md mx-auto text-center">
        <button onClick={signIn} className="w-full btn-primary px-8 py-4 text-lg">
          Sign in
        </button>
      </div>
    )
  }

  // Signed in but not in the list — an admin reset removed everyone.
  if (!user) {
    return (
      <div className="w-full max-w-md mx-auto text-center">
        <button onClick={() => void join()} className="w-full btn-primary px-8 py-4 text-lg">
          Add yourself
        </button>
      </div>
    )
  }

  return (
    <div className="w-full max-w-md mx-auto">
      {/* User Card */}
      <div className="card p-6 text-center mb-6">
        <Avatar avatar={user.avatar} name={user.name} />
        <h1 className="text-2xl font-bold text-gray-900">{user.name}</h1>
        <button
          onClick={() => void signOut()}
          className="mt-3 text-sm font-semibold text-gray-500 hover:text-gray-900"
        >
          Sign out
        </button>
      </div>

      {/* Admin Section - only show if user is admin */}
      {user.isAdmin && <AdminSection onReset={() => {}} />}
    </div>
  )
}
