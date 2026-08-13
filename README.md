# The Royal Council

*A companion app for a household that governs itself by delight.*

The Royal Council collects the week's logistics and things-to-remember as they
come up (**the Scroll**), prepares the agenda for **Sunday Court**
automatically, and conducts the meeting itself — with all the ceremony intact.
The ceremony is the product; duty is handled quickly so delight gets the
attention. Full product spec in [spec.md](spec.md); the printed charter that
inspired the design is [council.html](council.html).

**The creed:** *"We place the delight first, and let the rest fit around it."*

Same architecture as [Boring Challenge](https://github.com/buwilliams/boring-challenge):
zero dependencies, vanilla JS PWA, one tiny Node server, shared data as
flat-file JSON on a Fly volume.

## Live

https://royal-council.fly.dev — install to home screen from the browser menu.
Log in with the household PIN, then announce thyself.

### Forgot the PIN?

The PIN is a Fly secret and can't be read back from Fly. Any logged-in device
still has it in localStorage under `council.session.v1` — in the browser
console: `JSON.parse(localStorage.getItem('council.session.v1')).pin`. If no
device is logged in, reset it with `fly secrets set PIN=<new pin> -a royal-council`.

## Local dev

```
node server.js          # http://localhost:8080, data in ./data/
PIN=1234 node server.js # custom PIN (default 9090)
```

## Deploy

```
fly deploy
fly secrets set PIN=1234        # change the household PIN
```

Data lives on the `council_data` volume: `/data/council.json` (members, the
Scroll, decrees) and `/data/courts/<id>.json` (one file per Court — the
Ledger). The `USERS` env var (default `Buddy,Casey`) only seeds a fresh
install; after that, members are seated and unseated in-app from the Council
screen, where titles are chosen too.

## Layout

- `server.js` — static host + JSON API (`/api/*`), PIN via `x-pin` header,
  atomic flat-file writes
- `js/store.js` — client session, API layer, derived helpers (the reign
  streak, balance-scan quiet detection)
- `js/app.js` — all screens: the gate, home/capture, the seven proceedings of
  the ceremony, the Ledger, titles — plus the WebAudio fanfare and falling
  petals
- `css/style.css` — parchment charter design system (Fraunces + EB Garamond,
  oxblood and gold on parchment)

## The week in the app

Between Courts, anyone adds to the Scroll in under five seconds: a delight
sighting, a special resolution, a thing to remember, logistics. Decrees from
the last Court show as a checkable list, visually secondary by decree.

On Sunday, one tap calls the Court to session and walks the council through
the seven proceedings in order — Proclamation (with the Law of Introduction),
Music & Symbols, the Call for Special Resolutions, Standard Resolutions
(delight first, then duty kept brief, with the six-axis balance scan), Special
Resolutions, Resolution Summary, and the Conclusion Pronouncement with the
verdict — *did we live more by choice this week than last?* — and the closing
call-and-response. A verdict of "more by choice" rains rose petals. Everything
files itself into the Ledger, and the streak of Courts held is the council's
unbroken reign.
