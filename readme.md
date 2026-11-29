# [releases.kirillgroshkov.workers.dev](https://releases.kirillgroshkov.workers.dev)

> 🔥 Keep track of opensource releases 📦.

Moved from `releases.netlify.app` in November 2026: same app, same code, new address. The old
address only shows a page that links here ([netlify-moved/index.html](netlify-moved/index.html)).

[![Uptime Robot ratio (30 days)](https://img.shields.io/uptimerobot/ratio/m780525367-7efd11da78ed3262679d967a.svg?style=flat-square)](https://stats.uptimerobot.com/LvXvNC2j5)
[![](https://img.shields.io/badge/code_style-prettier-ff69b4.svg?style=flat-square)](https://github.com/prettier/prettier)
[![](https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square)](LICENSE)

<div align="center">
    <img width="160" src="public/static/img/logo1.png" alt="Releases">
    <br>
    <br>
    <img width="200" src="public/static/img/screen/screen1.png" alt="screenshot">
    <img width="200" src="public/static/img/screen/screen2.png" alt="screenshot">
    <br>
    <br>
</div>

Inspired by Sibbell <small>(that was recently closed)</small>.

Login with Github account.

Watch releases of your Github starred repositories.

One click to see release notes.

Backend with all the magic is [here](https://github.com/kirillgroshkov/kg-backend3).

# Features

- Free, open source.
- Simple github login. Automatically gets github stars.
- Built with free tier of cloud infrastructure. Big thanks to Cloudflare, Firebase, GCP, and Netlify
  (hosted it from 2018 to 2026).
- Near-realtime release notification (currently checks every hour).

Feature requests, issues, PRs are welcome!

# Stack (frontend)

- Preact
- Typescript
- Firebase Auth
- Hosted at Cloudflare Workers

## Develop

    pn dev

    pn build

_Support me with a Star!_
