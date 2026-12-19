import { defineConfig } from 'cf/config'

// Cloudflare Workers deployment, https://releases.kirillgroshkov.workers.dev. The app moved here from
// releases.netlify.app, which now only shows a "moved" page (see netlify.toml).
// Serves the vite build output as static assets, plus a small Worker (worker/index.ts) for /api/*.
// Static asset requests are free and don't count towards the Workers request limits, only /api/*
// requests do.
// public/_headers applies as is.
// Build settings (what goes into the static assets, source maps) live in vite.config.ts, where
// @cloudflare/vite-plugin builds the Worker next to the client.
// oxlint-disable-next-line import/no-default-export
export default defineConfig({
  worker: {
    name: 'releases',
    compatibilityDate: '2026-12-16',
    // No Preview or Version URLs (<branch|version>-releases.<subdomain>.workers.dev): GitHub login
    // only works on hosts listed in Firebase Auth's authorized domains, which can't be wildcards.
    // Explicit, because when omitted the setting follows workersDev (on). Preview builds are also off
    // in Workers Builds (dashboard), so only master deploys.
    previewUrls: false,
    entrypoint: './worker/index.ts',
    // Worker logs and traces in the dashboard (releases → Observability)
    observability: { enabled: true },
    assets: {
      // Client-side routes (/releases, /settings, ...) get index.html with 200
      notFoundHandling: 'single-page-application',
      // Only these requests run the Worker, everything else is served as static assets
      runWorkerFirst: ['/api/*'],
    },
  },
})
