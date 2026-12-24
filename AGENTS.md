## Project Overview

**kg-releases** is a Preact web app that tracks GitHub release notifications for starred
repositories. Users log in with GitHub (OAuth, handled by the backend), and a separate backend
(private repo) fetches/caches releases and sends email notifications.

Live at: https://releases.kirillgroshkov.workers.dev/ (Cloudflare Workers). The former
https://releases.netlify.app/ only shows a "moved" page now.

## Commands

```bash
pnpm dev              # Vite dev server on port 4100, auto-opens browser (/api/* runs the Worker)
pnpm build            # Production build → .cloudflare/output/v1/ (client assets and the Worker,
                      # also writes the bundle report .cloudflare/output/v1/workers/default/assets/stats.html)
pnpm lint             # Oxlint + oxfmt (via dev-lib)
pnpm test             # Vitest unit tests (via dev-lib)
pnpm check            # Check everything
```

Type checking separately:

```bash
dev-lib typecheck     # TypeScript check (tsc, covers .ts and .tsx)
```

Always run `pnpm check` before handing over the work.

## Git

Never create commits or push unless explicitly asked.

Never add Co-Authored-By Claude in the commit message.

## Code Style & Standards

- **Performance:** All code must be performance-optimized by default.
- **Consistency:** Strictly adhere to the existing codebase patterns.
- **Linting:** In-place rule overrides are permitted if necessary for working code; provide a brief
  justification for the override.

**Function ordering:** Follow top-down "newspaper style" - callers above callees. If function A
calls function B, A must appear above B in the file. Entry points and high-level logic at the top,
helper/implementation functions below. Read the file top-to-bottom like a newspaper: headline first,
then details.

```ts
// correct: caller above callee
function foo() {
  bar()
}
function bar() {}

// wrong: callee above caller
function bar() {}
function foo() {
  bar()
}
```

When changing code - DON'T remove pre-existing code comments, preserve them instead.

Don't use props destructuring for function arguments. Declare a `Props` interface and destructure
inside the function.

## Tech Stack

- **Preact 11** with TSX function components and hooks (core `preact`, not `preact/compat`)
- **@preact/signals** for state, **preact-iso** for routing
- **Vite** (built-in oxc JSX transform, `@prefresh/vite` HMR in dev), **TypeScript**, plain **CSS**
  (native nesting, no preprocessor)
- **pnpm** package manager
- **Sentry** (`@sentry/browser`) for error tracking
- **@naturalcycles/dev-lib** for shared lint/test/typecheck tooling
- Imports: Node subpath imports only. `#src/x.js` for `.ts` files, `#src/x.jsx` for `.tsx` files,
  assets with their real extension (`#src/css/global.css`). Never introduce `@/` aliases.

## Architecture

### Service Layer (`src/srv/`)

- `auth.service.ts` — GitHub login (see Auth) and what happens on a 401
- `releases.service.ts` — API calls to kg-backend3 for release data
- `api.service.ts` — HTTP client for `/api/releases` (same origin, see Auth)
- `model.ts` — TypeScript interfaces (Release, UserSettings, etc.)

### Auth

The backend (kg-backend3) does the GitHub OAuth flow and authenticates requests by an HttpOnly
session cookie, so the frontend never sees a credential. The Worker (`worker/index.ts`) forwards
`/api/releases/*` to the backend: being same-origin is what makes the cookie first-party. Login is a
full-page redirect to `/api/releases/auth/login`; the callback returns with `?login=1`
(`&newUser=1`) or `?authError=…`, handled in `main.tsx`. `store.user` (`uid`, `githubId`) is only a
hint that the user was logged in. When the API returns 401 for such a user, `onUnauthorized` logs in
again automatically, once per tab session. Unstar asks for the `public_repo` scope on demand, and
continues after the redirect (`loginToUnstar`). `pnpm dev` uses a separate OAuth App "Releases
(dev)" (callback on `localhost:4100` only) and the production backend. Details:
`docs/github-oauth-migration.md`.

### State (`src/store.ts`)

Module-level `@preact/signals`: one `store` object with a signal per field, derived values as
`computed` (`releasesByDay`, `releasesLastDay`, `showScanningResumed`, `releasesCount`) and actions
as exported functions (`addReleases`, `onBackendResponse`, ...). A module-level `effect` persists
`counter`, `releases`, `starredRepos`, `user` and `scanningResumedDismissedAt` to localStorage under
the `state` key. `appReady` gates the router until bootstrap has finished. Never mutate nested
objects, replace the signal value:
`store.feedOptions.value = { ...store.feedOptions.value, ...patch }`.

### Routing (`src/router.tsx`)

preact-iso `Router`; each route component wraps its page in a `Guard`: `guestOnlyGuard` (`/`,
redirects logged-in users to `/releases`) and `loggedInGuard` (`/releases`, `/settings`, redirect
guests to `/`). Guards read the user with `peek()`, so they run on navigation only (like the former
`beforeEnter` guards), not reactively. `AppRouter` renders nothing until `appReady` is true.
Navigation inside components: `const { route } = useLocation()`, then `route('/releases')`.

### Components (`src/components/`)

- `Icon.tsx` — SVG icon from an `@mdi/js` path
- `NavLink.tsx` — header link. On the current page it renders without `href` (a non-focusable
  placeholder link, you cannot navigate to the page you are on) with `aria-current="page"`. Plain
  `<a>` tags already navigate client-side (`LocationProvider` intercepts the click), so prefer them
  anywhere the active state is not needed.

### Pages (`src/pages/`)

- `HomePage.tsx` (+ `HomePage.css`) — Login screen (guest-only)
- `ReleasesPage.tsx` — Main releases feed grouped by date. `releasesLoader.ts` holds the day-walking
  fetch logic, the grouping and the unstar dialog state as module-level signals, so the component
  only renders. Within a day, repos are sorted favorites first, then semver, then non-semver (their
  tags are marked with a dotted underline). Sorting never moves rows from under the user: favorites
  are sorted by a snapshot (`sortFavoriteRepoSet`) updated only on reload, and "Load more" only adds
  days below, as days are shown only once complete (fetched by UTC day, shown by local day, see
  `firstCompleteDay`).
- `SettingsPage.tsx` — User ID, logout. The email notification preferences are commented out while
  notifications are not sent

### CSS (`src/css/global.css`)

Tokens as custom properties on `:root` (light only; a dark block can redefine them later), base,
header, buttons, rows (`<details>/<summary>`), dialog, notice, forms and `.md` release notes.
Page-only rules live in a `*.css` next to the page, imported from the page module.

### Bootstrap Flow (`src/main.tsx`)

Imports `global.css` → `initErrorHandlers()` (Sentry loads lazily, on the first error) →
`takeLoginResult()` → `render(<App />)` → loads the user: awaited right after a login, in the
background for a returning user, not at all for guests → hides the loader → `appReady.value = true`.

### Patterns

- `@_Memo()` decorator for memoizing service initialization
- `withProgress()` sets ghost mode during async operations and handles errors
- In components, read `signal.value` to subscribe; for attributes always use `.value`
  (`disabled={store.ghostMode.value}`). Never create module-level signals inside components.
- Preact core, not compat: `class` (not `className`), `onInput` for text inputs (`onChange` only
  fires on blur), `useRef<T>(null)` needs the explicit `null`.

## Deployment

Cloudflare Workers, deployed with the Cloudflare CLI `cf` (https://developers.cloudflare.com/cf/),
not Wrangler: don't add Wrangler or Wrangler commands back. `cloudflare.config.ts` serves the client
build as Workers Static Assets with the built-in SPA fallback, plus a small Worker
(`worker/index.ts`) that runs for `/api/*` only. `public/_headers` and `public/.assetsignore` apply
as is. `@cloudflare/vite-plugin` (in `vite.config.ts`) builds both into `.cloudflare/output/v1/`
(Build Output, gitignored), and runs the Worker in workerd for `pnpm dev` and `pnpm preview`, so
`/api/*` works locally and `pnpm preview` serves the build the way Cloudflare does.
`pnpm deploy-cloudflare` builds and deploys from your machine (sign in once with
`pnpm exec cf auth login`, `cf` doesn't reuse a Wrangler login); `pnpm exec cf deploy --dry-run`
validates without signing in. CI is Workers Builds (Cloudflare dashboard → Worker `releases` →
Settings → Builds, not in the repo): build command `pnpm build`, deploy command
`pnpm exec cf deploy --prebuilt`, which deploys that build without building again (master →
production). Preview builds are disabled (and `previewUrls: false`): GitHub login works only on the
single callback host of the OAuth App, so per-branch URLs couldn't log in.

The former releases.netlify.app is frozen: Netlify builds are stopped, and on every path it shows
the static "moved" page from `netlify-moved/`, published by `netlify.toml`. Leave both exactly as
they are, never edit, move or delete them: they are the record of what's deployed there, and the
live page links to `netlify-moved/index.html` on master as proof that it's not phishing. Their
mentions of `wrangler.jsonc` (and the page's link to it) are stale since the move to `cf`: the file
was deleted on purpose, don't recreate it.
