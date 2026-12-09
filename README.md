# Taekwondo Scoreboard

A browser-based scoring system for taekwondo sparring (kyorugi) competitions. Judges score on their phones, a recorder runs the match from a laptop, and a TV shows the scoreboard. Everything syncs in real time. You don't need dedicated scoring hardware.

It was built for a school taekwondo tournament in South Korea and runs in production on Cloudflare Workers. The user interface and manual are in Korean.

![Recorder console during a match](public/manual/o03-console-running.png)

## Features

- **Four screens for one court:** a scoreboard for spectators (TV), a judge pad (phone), a recorder console (laptop), and tournament admin.
- **Multi-judge scoring:** judges' inputs are combined within a configurable time window, and a point counts only when enough judges agree. The recorder can enter or correct scores directly.
- **Rule presets:** built-in presets for the World Taekwondo (WT) 2026 rules and the Korea Taekwondo Association (KTA) 2026 rules. You can also write your own (round time, rest time, point values, penalty limits, judge quorum, and more). Rule values are never hard-coded.
- **Brackets from a roster:** upload a roster (CSV or Excel), and the app groups athletes by weight class and builds single-elimination brackets across courts. Winners advance automatically. It supports team events and optional bronze matches.
- **Joining by PIN or QR code:** each court gets PINs and QR codes for judges, the recorder, and the scoreboard. The printable access sheet can be reprinted at any time.
- **Results:** final rankings, plus CSV exports of results and full match logs, with WT result codes.
- **Single-laptop mode:** one laptop can run both the recorder console and the TV scoreboard.

## Screenshots

| Judge pad | Scoreboard | Bracket |
|---|---|---|
| ![Judge pad](public/manual/j04-pad.png) | ![Scoreboard](public/manual/b04-running.png) | ![Bracket](public/manual/a09-bracket.png) |

All names in the screenshots and test data are synthetic.

## Architecture

- **Cloudflare Workers** serves the pages and the API, and uses **D1** (SQLite) for tournaments, courts, matches, and audit logs.
- **One Durable Object per court** holds the live match state and fans updates out over **WebSockets**.
- **Frontend:** vanilla JavaScript ES modules with no build step and no runtime dependencies. The scoring and clock logic in `public/shared/` is pure and shared by the browser and the Worker.
- **Admin sign-in:** Google sign-in (ID tokens only), limited to one Google Workspace domain plus an admin list. Judges and recorders join with a PIN, not an account.
- **Security:** CSP with per-request nonces, signed sessions, and PIN attempt limits per device.

## Quality

- 870 unit and integration tests run on the real Workers runtime (`@cloudflare/vitest-pool-workers`), with 97% coverage of the core logic.
- 38 end-to-end tests run with Playwright.
- A load test script simulates 8 courts for 10 minutes (`scripts/load/run.mjs`).

## Setup

You need a current Node.js LTS release and a Cloudflare account.

```bash
npm ci
npx wrangler d1 create tkd           # copy the database_id into wrangler.jsonc
```

Edit `wrangler.jsonc` and replace every value marked `[설정]`:

| Key | Value |
|---|---|
| `database_id` | the ID from `wrangler d1 create` |
| `ALLOWED_DOMAIN` | the Google Workspace domain allowed to sign in, e.g. `example.org` |
| `ADMIN_EMAILS` | comma-separated list of initial admins |
| `GOOGLE_CLIENT_ID` | an OAuth web client ID from Google Cloud Console. Add your deploy URL and `http://localhost:8787` as authorized JavaScript origins. |
| `routes` (optional) | your custom domain |

Set three secrets, each at least 32 characters long. Don't change them later: rotating `PIN_SECRET` invalidates every court PIN.

```bash
npx wrangler secret put PIN_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ACCESS_SECRET
```

Apply the migrations and deploy:

```bash
npm run migrate:remote
npm run deploy
```

## Local development

Create `.dev.vars` with the three secrets and `ADMIN_EMAILS`, then run:

```bash
npm run migrate:local
npm run dev           # http://localhost:8787
npm test              # unit and integration tests
npm run test:e2e      # Playwright, needs Chrome
```

## Documentation

These documents are in Korean.

- `public/manual/index.html`: the user manual, served at `/manual/`
- `docs/PRD.md`: requirements and decisions
- `docs/research/`: research on the WT and KTA rules, weight classes, and existing commercial and open-source systems. The rule PDFs aren't included for copyright reasons; their source URLs are listed in `wt-rules-research.md`, section F.

## How it was built

This project was designed and built by one teacher working with [Claude Code](https://claude.com/product/claude-code). `CLAUDE.md` and `docs/HANDOFF.md` are the working notes used across sessions.

## License

[MIT](LICENSE)
