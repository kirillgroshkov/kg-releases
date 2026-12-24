import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loginToUnstar, loginUrl, onUnauthorized, takeLoginResult } from '#src/srv/auth.service.js'
import { isUserPersisted, onBackendResponse, resetStore, store, toStoreUser } from '#src/store.js'

const ORIGIN = 'https://releases.kirillgroshkov.workers.dev'

// The parts of the browser that auth.service and the store use
const local = new Map<string, string>()
const session = new Map<string, string>()
const pageshowListeners: (() => void)[] = []
const assign = vi.fn<(url: string) => void>()
const replace = vi.fn<(url: string) => void>()
const replaceState = vi.fn<(state: unknown, unused: string, url: URL) => void>()

beforeEach(() => {
  newPage()
  local.clear()
  session.clear()
  vi.clearAllMocks()

  // dev-lib's vitest config unstubs globals before each test
  vi.stubGlobal('localStorage', mockStorage(local))
  vi.stubGlobal('sessionStorage', mockStorage(session))
  vi.stubGlobal('history', { state: null, replaceState })
  vi.stubGlobal('addEventListener', (_: string, fn: () => void) => pageshowListeners.push(fn))
  openUrl('/releases')
  resetStore()
})

describe('loginUrl', () => {
  it('should encode returnTo, and add the scope only when requested', () => {
    expect(loginUrl('/releases?a=1&b=2')).toBe(
      '/api/releases/auth/login?returnTo=%2Freleases%3Fa%3D1%26b%3D2',
    )
    expect(loginUrl('/releases', 'public_repo')).toBe(
      '/api/releases/auth/login?returnTo=%2Freleases&scope=public_repo',
    )
  })
})

describe('takeLoginResult', () => {
  it('should return the result of the login, and remove only it from the url', () => {
    openUrl('/settings?a=1&login=1&newUser=1#b')
    expect(takeLoginResult()).toEqual({ loggedIn: true, newUser: true })
    expect(replaceState).toHaveBeenCalledOnce()
    expect(replaceState.mock.calls[0]![2].href).toBe(`${ORIGIN}/settings?a=1#b`)
  })

  it('should not touch the url without a login result', () => {
    openUrl('/releases?a=1')
    expect(takeLoginResult()).toEqual({ loggedIn: false, newUser: false })
    expect(replaceState).not.toHaveBeenCalled()
  })

  it('should return pendingUnstar once, after a successful login', () => {
    loginToUnstar('org/a')
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      '/api/releases/auth/login?returnTo=%2Freleases&scope=public_repo',
    )

    openUrl('/releases?login=1')
    expect(takeLoginResult().pendingUnstar).toBe('org/a')
    expect(takeLoginResult().pendingUnstar).toBeUndefined()
  })

  it.each(['/releases?authError=access_denied', '/releases'])(
    'should forget pendingUnstar when the login did not succeed: %s',
    path => {
      loginToUnstar('org/a')

      openUrl(path)
      expect(takeLoginResult().pendingUnstar).toBeUndefined()
      openUrl('/releases?login=1')
      expect(takeLoginResult().pendingUnstar).toBeUndefined()
    },
  )
})

describe('onUnauthorized', () => {
  it('should log in again automatically, once for parallel requests', () => {
    store.user.value = { uid: 'u1' }
    openUrl('/settings?a=1')
    onUnauthorized()
    onUnauthorized()

    expect(assign).toHaveBeenCalledExactlyOnceWith(
      '/api/releases/auth/login?returnTo=%2Fsettings%3Fa%3D1',
    )
    expect(replace).not.toHaveBeenCalled()
    expect(store.user.value.uid).toBe('u1')
  })

  it('should continue as a guest when the automatic login did not help', () => {
    store.user.value = { uid: 'u1' }
    onUnauthorized()
    expect(assign).toHaveBeenCalledOnce()

    newPage()
    onUnauthorized()
    expect(assign).toHaveBeenCalledOnce()
    expect(replace).toHaveBeenCalledExactlyOnceWith('/')
    expect(store.user.value).toEqual({})
    expect(isUserPersisted()).toBe(false)
  })

  it('should not log in again when the user has logged out in another tab', () => {
    store.user.value = { uid: 'u1' }
    local.set('state', JSON.stringify({ user: {} })) // by the other tab

    onUnauthorized()
    expect(assign).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledExactlyOnceWith('/')
    expect(store.user.value).toEqual({})
  })
})

describe('store.user', () => {
  it('should keep only the hint from what Firebase Auth persisted', () => {
    const user = { uid: 'u1', email: 'a@b.c', idToken: 'secret', photoURL: 'https://a.b/c' }
    expect(toStoreUser(user)).toEqual({ uid: 'u1' })
    expect(toStoreUser({ uid: 'u1', githubId: 123 })).toEqual({ uid: 'u1', githubId: 123 })
    expect(toStoreUser(undefined)).toEqual({})
  })

  it('should be set from userFM, and persisted', () => {
    expect(isUserPersisted()).toBe(false)
    onBackendResponse({ userFM: { id: 'u1', username: 'a', githubId: 123 } as any })
    expect(store.user.value).toEqual({ uid: 'u1', githubId: 123 })
    expect(isUserPersisted()).toBe(true)
  })
})

/**
 * A page load, or the page restored by the back button: both make onUnauthorized work again.
 */
function newPage(): void {
  pageshowListeners.splice(0).forEach(fn => fn())
}

function openUrl(path: string): void {
  const { href, pathname, search } = new URL(path, ORIGIN)
  vi.stubGlobal('location', { href, pathname, search, assign, replace })
}

function mockStorage(map: Map<string, string>): Partial<Storage> {
  return {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: k => void map.delete(k),
  }
}
