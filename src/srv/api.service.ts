import { topbar } from '@naturalcycles/js-lib/browser'
import { getFetcher } from '@naturalcycles/js-lib/http'
import { isUnauthorizedError } from '#src/error.js'
import { onUnauthorized } from '#src/srv/auth.service.js'

/**
 * Same origin: the Worker (worker/index.ts) forwards it to the Backend. That's what makes the browser
 * send the session cookie, which is the only authentication (HttpOnly, so it's not visible here).
 */
const baseUrl = '/api/releases'

/**
 * Requests can overlap (e.g. a background unstar during a reload), so the topbar is hidden only
 * when the last one finishes. afterResponse runs once per request, for errors too.
 */
let pendingRequests = 0

export const api = getFetcher({
  logResponse: true,
  baseUrl,
})
  .onBeforeRequest(() => {
    pendingRequests++
    topbar.show()
  })
  .onError(err => {
    if (isUnauthorizedError(err)) onUnauthorized()
  })
  .onAfterResponse(() => {
    if (--pendingRequests === 0) topbar.hide()
  })
