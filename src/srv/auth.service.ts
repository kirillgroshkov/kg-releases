import { clearUser, isUserPersisted } from '#src/store.js'

/*
GitHub login lives in the Backend: /api/releases/auth/login redirects to GitHub, and GitHub back to
the Backend's callback, which sets an HttpOnly session cookie and redirects to `returnTo`.
The frontend never sees the credential. store.user is only a hint that the user was logged in.
 */

/**
 * sessionStorage (per tab): the automatic login was already tried, see onUnauthorized.
 */
const AUTO_LOGIN_KEY = 'autoLogin'
/**
 * sessionStorage (per tab): repo to unstar after the user grants the permission, see
 * loginToUnstar. Not in the url, so that a link can never trigger an unstar.
 */
const PENDING_UNSTAR_KEY = 'pendingUnstar'

/**
 * GitHub OAuth scope, required to star/unstar repos (GitHub has no narrower scope for stars).
 * Requested on demand (on first unstar), not at login.
 */
const GITHUB_STARS_SCOPE = 'public_repo'

export interface LoginResult {
  /**
   * The user has just returned from a successful login.
   */
  loggedIn: boolean
  newUser: boolean
  /**
   * The login failed, e.g `access_denied` when the user cancelled on GitHub.
   */
  authError?: string
  /**
   * Repo to unstar now, as its permission was just granted (see loginToUnstar).
   */
  pendingUnstar?: string
}

/**
 * Full-page redirect. Users who authorized the app before return right away, without a consent screen.
 */
export function login(): void {
  location.assign(loginUrl('/releases'))
}

/**
 * Login that also asks for the permission to unstar. The unstar continues after the return, as this
 * page is gone by then: see takeLoginResult.
 */
export function loginToUnstar(repoFullName: string): void {
  sessionStorage.setItem(PENDING_UNSTAR_KEY, repoFullName)
  location.assign(loginUrl('/releases', GITHUB_STARS_SCOPE))
}

export function loginUrl(returnTo: string, scope?: string): string {
  const params = new URLSearchParams({ returnTo, ...(scope && { scope }) })
  return `/api/releases/auth/login?${params.toString()}`
}

/**
 * Returns what the login callback added to the url, and removes it from the address bar.
 * Call before the first render, so the router starts with the clean url.
 */
export function takeLoginResult(): LoginResult {
  const url = new URL(location.href)
  const { searchParams } = url
  const loggedIn = searchParams.has('login')
  const newUser = searchParams.has('newUser')
  const authError = searchParams.get('authError') || undefined

  if (loggedIn || newUser || authError) {
    for (const param of ['login', 'newUser', 'authError']) searchParams.delete(param)
    history.replaceState(history.state, '', url)
  }

  // Removed even if the login didn't succeed (cancelled, or left with the back button): otherwise
  // some later login in this tab would unstar the repo out of the blue
  const pendingUnstar = sessionStorage.getItem(PENDING_UNSTAR_KEY) || undefined
  sessionStorage.removeItem(PENDING_UNSTAR_KEY)

  return { loggedIn, newUser, authError, pendingUnstar: loggedIn ? pendingUnstar : undefined }
}

let leavingPage = false

/**
 * The session cookie is missing, expired or revoked. If the user was logged in: log in again
 * automatically, which is invisible to those signed in to GitHub. Only once per tab session, so it
 * can't loop (e.g when cookies are blocked). Otherwise continue as a guest.
 */
export function onUnauthorized(): void {
  // Requests run in parallel (init and the feed), so there can be a few 401s: only the first one counts
  if (leavingPage) return
  leavingPage = true
  // The back button can bring this page back as it was (bfcache)
  globalThis.addEventListener('pageshow', () => (leavingPage = false), { once: true })

  if (isUserPersisted() && !sessionStorage.getItem(AUTO_LOGIN_KEY)) {
    sessionStorage.setItem(AUTO_LOGIN_KEY, '1')
    location.assign(loginUrl(location.pathname + location.search))
    return
  }

  clearUser()
  location.replace('/')
}
