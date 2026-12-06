'use client'

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { api, ApiError, type OrgProfile, type Role } from '@/lib/api'

/**
 * Roles are ranked, matching ROLE_RANK on the backend: an owner can do
 * anything an admin can. Compared by rank rather than equality so call sites
 * ask for a minimum instead of listing every role that qualifies.
 */
const ROLE_RANK: Record<Role, number> = { member: 1, admin: 2, owner: 3 }

interface AuthContextType {
  user: OrgProfile | null
  role: Role
  /**
   * Whether the signed-in user meets a minimum role.
   *
   * This only decides what the interface offers. The API enforces the same
   * rule independently, so hiding a button is a courtesy, never the control.
   */
  can: (minimum: Role) => boolean
  isLoading: boolean
  /** True when the session check failed for a reason other than being signed out. */
  error: boolean
  isAuthenticated: boolean
  /** Resolves true when an authenticator code is still needed. */
  login: (email: string, password: string, rememberMe?: boolean) => Promise<boolean>
  loginWithCode: (code: string) => Promise<void>
  /** Re-read the profile, e.g. after settings change what it reports. */
  refresh: () => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  switchOrganisation: (orgId: string) => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<OrgProfile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(false)
  const router = useRouter()
  const pathname = usePathname()

  // The session is an httpOnly cookie this code cannot see, so the only way
  // to know whether there is one is to ask.
  useEffect(() => {
    api.getMe()
      .then(setUser)
      .catch((err) => {
        // Only a definite 401/403 means signed out; a network or 5xx failure
        // must not bounce a signed-in user to the login page.
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) setUser(null)
        else setError(true)
      })
      .finally(() => setIsLoading(false))
  }, [])

  // Protect dashboard routes. An admin whose organisation profile is
  // missing details finishes it first; the API refuses drives until then.
  useEffect(() => {
    if (isLoading || error || !pathname?.startsWith('/dashboard')) return
    if (!user) router.replace('/auth/login')
    else if (
      user.profile_complete === false &&
      user.role !== 'member' &&
      pathname !== '/dashboard/settings'
    ) router.replace('/dashboard/settings')
  }, [isLoading, error, user, pathname, router])

  // Sets the session cookie and answers with the profile, unless the account
  // has two-factor on: then the code step finishes it.
  const login = useCallback(async (email: string, password: string, rememberMe = false) => {
    const result = await api.login({ email, password, remember_me: rememberMe })
    if ('mfa_required' in result) return true
    setUser(result)
    return false
  }, [])

  const loginWithCode = useCallback(async (code: string) => {
    setUser(await api.loginTwoFactor(code))
  }, [])

  const refresh = useCallback(async () => {
    setUser(await api.getMe())
  }, [])

  // Nothing is signed in yet: the account exists once the emailed link is used.
  const register = useCallback(async (name: string, email: string, password: string) => {
    await api.register({ name, email, password })
  }, [])

  // Defaults to the least privileged role, so a profile that arrives without
  // one offers fewer actions rather than more.
  const role: Role = user?.role ?? 'member'
  const can = useCallback(
    (minimum: Role) => ROLE_RANK[role] >= ROLE_RANK[minimum],
    [role],
  )

  // Every page holds data fetched for the organisation it was opened under,
  // so a switch reloads the dashboard rather than patching state in place.
  const switchOrganisation = useCallback(async (orgId: string) => {
    await api.switchOrganisation(orgId)
    window.location.assign('/dashboard')
  }, [])

  const logout = useCallback(async () => {
    // Signed out locally even if the request fails; the cookie then simply
    // expires on its own.
    await api.logout().catch(() => {})
    // The redirect effect above takes the user to the login page.
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        can,
        isLoading,
        error,
        isAuthenticated: !!user,
        login,
        loginWithCode,
        refresh,
        register,
        logout,
        switchOrganisation,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
