import '#src/css/global.css'
import { render } from 'preact'
import { App } from '#src/App.jsx'
import { withProgress } from '#src/decorators/decorators.js'
import { prod } from '#src/env.js'
import { captureException, errorDialog, initErrorHandlers } from '#src/error.js'
import { unstar } from '#src/pages/releasesLoader.js'
import { takeLoginResult } from '#src/srv/auth.service.js'
import { releasesService } from '#src/srv/releases.service.js'
import { appReady, store } from '#src/store.js'

// oxlint-disable-next-line unicorn/prefer-top-level-await
void main()

async function main(): Promise<void> {
  console.log({ prod })

  // Error handlers go first
  initErrorHandlers()

  globalThis.addEventListener('unhandledrejection', event => {
    console.log('unhandledRejection')
    const err = event.reason
    if (err) {
      event.preventDefault()
      errorDialog(err)
    }
    // otherwise - let it propagate
  })

  const { loggedIn, newUser, authError, pendingUnstar } = takeLoginResult()

  // mount should happen after the error handlers are set up (originally: after Sentry.init, according to Sentry)
  render(<App />, document.querySelector('#app')!)

  if (loggedIn) {
    // Awaited, as it sets store.user, which the route guards need
    await withProgress(async () => await releasesService.init())
  } else if (store.user.value.uid) {
    void releasesService.init()
  }

  hideLoader()
  appReady.value = true

  if (newUser) {
    alert(
      'Welcome to Releases!\nDepending on the number of stars it may take few minutes to import your starred repos and scan them.',
    )
  }
  if (authError) onAuthError(authError)
  if (pendingUnstar) void unstar(pendingUnstar)

  deleteFirebaseAuth()
}

function onAuthError(authError: string): void {
  // The user cancelled on GitHub
  if (authError === 'access_denied') return

  const err = new Error(`authError: ${authError}`)
  console.error(err)
  captureException(err)
  // authError is not shown: it comes from the url, so a link could put any text here
  alert(
    authError === 'state'
      ? 'Login with GitHub took too long, or cookies are blocked. Please try again.'
      : 'Login with GitHub failed. Please try again.',
  )
}

/**
 * One-off cleanup: Firebase Auth, used until December 2026, kept its long-lived refresh token here.
 * Remove a few months after that. No-op if it doesn't exist.
 */
function deleteFirebaseAuth(): void {
  indexedDB.deleteDatabase('firebaseLocalStorageDb')
}

function hideLoader(): void {
  const loader = document.querySelector('#loading0')
  if (!loader) return

  loader.addEventListener('transitionend', () => loader.remove(), { once: true })
  loader.classList.add('opacity0')
  // Fallback: transitionend may never fire (e.g. background tab, cancelled transition),
  // so don't rely on it alone. It's only a cleanup (pointer-events: none already unblocks clicks),
  // so the delay is generous: the main thread is often busy rendering right after this call,
  // which delays the start of the 100ms fade, and a short timer would cut it off.
  setTimeout(() => loader.remove(), 2000)
}

// Debug
// const w: any = window
// w.state = () => _deepCopy(store.state)
// w.commit = (type: string, payload?: any) => {
//   store.commit(type, payload)
//   return w.state()
// }
// w.reset = () => {
//   store.commit('reset')
//   return w.state()
// }
// w.getters = store.getters
// w.app = app
// w.clearReleases = () => {
//   store.commit('extendState', { releases: {} })
// }
// w.throwError = () => {
//   throw new Error('my error')
// }
