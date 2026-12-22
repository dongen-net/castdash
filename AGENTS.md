# castdash

Keeps a touch dashboard on a Google Nest Hub: room control through Voto (setpoint, on/off) and today's running cost from Cost Monitor. A Homey app casts the page and serves its data; the page itself is static and hosted on GitHub Pages.

Documentation and user-facing text are in Dutch. Code, identifiers and commit messages are in English.

**This repository is public.** Never commit keys, tokens, IP addresses, device ids, names of residents or readings from the house. Use `192.168.1.10` and made-up ids in examples.

## Architecture

```
Voto device ──┐                             ┌── GitHub Pages (page/)
              ├─ Homey ── app/ ──castv2──> Nest Hub: DashCast ── page
Cost Monitor ─┘            └────── /state, /setpoint, /power <────┘
```

- **`app/`**: Homey SDK v3 app in TypeScript. One device per Hub.
- **`page/`**: static HTML, CSS and ES modules without a build step. Runs in the Hub's browser at 1024x600.
- **`docs/decisions/`**: architecture decision records. Read them before changing hosting, casting or climate behaviour.

### app layout

| Path | Role |
|---|---|
| `app.ts` | Homey wiring: authorises API requests, reads and writes the linked Voto, reads Cost Monitor |
| `api.ts` | App API handlers, a thin layer over `app.ts` |
| `drivers/nest_hub/` | Discovery, pairing, Flow cards; the device connects `DashboardKeeper` to its settings and store |
| `settings/index.html` | Links a Voto to each Hub and renews keys |
| `lib/keeper.ts` | `DashboardKeeper`: the check loop, back-off and the cast sequence. Depends only on `KeeperPorts` |
| `lib/dashboard.ts` | `decide()`: what to do given the running apps and our session |
| `lib/castClient.ts`, `lib/castFrame.ts` | The part of the Cast v2 protocol this app needs, over TLS |
| `lib/castUrl.ts` | Homey's HTTPS address and the URL that is cast |
| `lib/hubKey.ts`, `lib/timeWindow.ts`, `lib/room.ts`, `lib/power.ts`, `lib/costs.ts` | Key check, time window, Voto limits and mapping, mode for on/off, Cost Monitor mapping |

Everything in `lib/` is free of the Homey SDK. Add new logic there with a test.

### page layout

| Path | Role |
|---|---|
| `app.js` | DOM, polling and taps |
| `model.js` | Logic without DOM or network, tested in `page-tests/` |
| `homey.js` | API client |
| `cast.js` | Starts the Cast framework and keeps the page on the Hub |

## Rules that are easy to break

- **Voto stays the controller.** Write only `target_temperature` and `thermostat_mode` of the linked Voto. No climate logic here. The page only sends on or off; the app returns to the last mode other than off, kept per Hub in the device store and followed live.
- **Never stop or replace someone else's session.** The app stops only a session it started (`DashboardSession` in the device store) or a leftover idle screen.
- **An idle Nest Hub reports no apps at all**, not the backdrop. Both count as idle.
- **Every public endpoint checks Hub and key first**, with one identical 403 for an unknown Hub and a wrong key.
- **The key travels in the URL fragment.** Never put it in a query string to the page host, in storage or in a log line.
- **Cast with `force: true`.** The page must be the top-level receiver; inside DashCast's iframe nothing was measured (ADR 0002). DashCast then sends no confirmation.
- **Cast tricks measured on a real Hub**, all needed: `disableIdleTimeout` and `touchScreenOptimizedApp`; hiding `<touch-controls>`, which swallows every tap; loading an image every 9 minutes, or the Hub closes the page after about 10.

## API contract

`DashboardState` in `app/app.ts` is shared by the app and the page. They deploy separately, so change it in a compatible way or raise `v`; the page must also work with the app version before it. The app version is part of the cast URL, so raise it when Hubs should load a changed page.

## Commands

From `app/`:

```bash
npm ci
npm test
npm run typecheck
npm run lint
npm run validate          # homey app validate --level=publish
```

From the root:

```bash
node --test page-tests/*.test.mjs
node page-tests/fake-homey.mjs    # page with a fake Homey on localhost
```

Installing on a Homey and casting to a Hub change a real house: do so only when the owner asks.

## Conventions

- `.homeycompose/` and the `*.compose.json` files are the source; `app.json` is generated. CI fails when they differ.
- Use `this.homey.setTimeout`, never global timers, outside the short-lived timeouts in `castClient.ts`.
- Log a failure once per streak; the check loop and the page's polling run all day.
- Comments explain why, not what.
- CI runs on GitHub-hosted runners: the organisation's own runners do not serve public repositories.
