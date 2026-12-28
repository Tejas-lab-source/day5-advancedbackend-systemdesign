# Day 05/21 - WebTransport: Multiplayer Game State

A small multiplayer arena in the browser. Players move and collect coins.

- **Positions** travel as fast **datagrams**. If one is lost, nobody sends it again. The next one is newer anyway.
- **Joins, scores and coins** travel on a **reliable stream**. They always arrive, in order.

The page shows the same game twice, side by side. The left side gets positions by datagrams. The right side gets everything on one ordered stream. Turn up the simulated packet loss and watch the right side freeze and jump.

Part of my series "21 Days of Advanced Backend & System Design".

<!-- ======== ADD YOUR SCREENSHOTS AND VIDEO HERE ======== -->
> **Video:** _add LinkedIn video link here_
>
> **Screenshot, healthy network:** _add image here_
>
> **Screenshot, 30% simulated loss:** _add image here_
<!-- ===================================================== -->

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React)"]
    L["Left arena<br/>lane: datagram"]
    R["Right arena<br/>lane: ordered-stream"]
    UI["Loss and delay sliders"]
  end
  subgraph Node["One Node.js process"]
    HTTP["HTTP server, TCP 8080<br/>page, /health, slider API"]
    RELAY["Lossy relay, UDP 4433<br/>SIMULATED packet loss and delay"]
    WT["WebTransport server, UDP 4434<br/>HTTP/3 over QUIC"]
    GAME["Game<br/>20 ticks per second"]
  end
  L <-->|"QUIC connection 1"| RELAY
  R <-->|"QUIC connection 2"| RELAY
  RELAY <--> WT
  WT <--> GAME
  UI -->|"plain HTTP"| HTTP
  HTTP -->|"set loss and delay"| RELAY
```

The relay drops **real QUIC packets**. It cannot read them, because they are encrypted. So it cannot treat the two sides differently. The freeze is made by QUIC itself, when it waits for a lost packet. Nothing in the UI fakes it.

## Run it

You need [Node.js](https://nodejs.org) 26 LTS (22.18 or newer also works) and **Google Chrome**.

Install once:

```bash
npm ci
```

Start everything:

```bash
npm start
```

Open **http://localhost:8080** in Chrome, press **Play**, then **Add 3 bots**. Move with WASD or the arrow keys.

| System | Notes |
|---|---|
| Windows 10/11 (x64) | Use Command Prompt or Git Bash. If PowerShell says "running scripts is disabled", use Command Prompt. Windows on ARM has no prebuilt library. The x64 version of Node.js should work there, but this was not tested. |
| macOS (Apple chip or Intel) | Nothing special. |
| Linux (x64 or arm64) | Needs glibc 2.38 or newer, for example Ubuntu 24.04. |

You do not need Docker: there is no database and no broker, only one process.

For a second player, open a second **window** (not a tab in the same window, because browsers pause hidden tabs).

### All commands

| Command | What it does |
|---|---|
| `npm start` | Builds the page and starts everything |
| `npm run cert` | Makes a new certificate. Restart the server and reload the page after it |
| `npm run demo:loss` | Measures both ways at 0, 10, 20 and 30% simulated loss and prints a table |
| `npm test` | Unit tests, and the failure case over real QUIC connections |
| `npm run test:browser` | The failure case in real Chromium. First run `npx vite build` and `npx playwright install chromium` |
| `npm run typecheck` | TypeScript check |
| `npm run dev` | For changing the code. Open the Vite address (http://localhost:5173) |

Settings are in [.env.example](.env.example). Copy it to `.env` only if you want to change a port. Health check: http://localhost:8080/health

### The certificate

WebTransport always needs TLS. The server makes its own ECDSA certificate in `certs/`, valid for 13 days, and gives its hash to the page. Chrome accepts it through the `serverCertificateHashes` option. Browsers allow this only for certificates of 14 days or less. The server makes a new one at start when less than one day is left. You do not install anything in your system.

## Try the failure demo

1. Press **Play**, then **Add 3 bots**. Both arenas move the same way.
2. Press **Break the network (30%)**.
3. Right side: the badge turns red, **FROZEN**, then the players jump. Left side: still playable.
4. Compare **Longest freeze** and **Time frozen** under each arena.
5. Press **Heal it (0%)**. After 10 seconds both sides are clean again, and both show the same number of coins.

Without a browser, use `npm run demo:loss`. This is one real run (cloud Linux machine, Node 22, 60 ms simulated delay each way, 15 seconds per level). Loss is random, so your numbers will be different:

| Simulated loss | Positions by | Positions lost | Time frozen | Longest freeze |
|---|---|---|---|---|
| 0% | datagrams | 0 | 0% | 0 ms |
| 0% | ordered stream | 0 | 0% | 0 ms |
| 10% | datagrams | 28 | 0.2% | 16 ms |
| 10% | ordered stream | 0 | 13.9% | 323 ms |
| 20% | datagrams | 61 | 0.7% | 66 ms |
| 20% | ordered stream | 0 | 44.3% | 501 ms |
| 30% | datagrams | 92 | 3.8% | 149 ms |
| 30% | ordered stream | 0 | 62.1% | 1515 ms |

"Frozen" means: the picture had no newer position to move to, so it stood still.

## Folder structure

```text
shared/            used by browser, server and tests
  protocol.ts        message formats: binary positions, JSON events, frames
  snapshotBuffer.ts  ignore old positions, interpolation, server clock
  freezeMeter.ts     measures how long the picture stood still
server/
  index.ts           starts everything
  game.ts            game rules, no network code
  gameServer.ts      sessions and the 20 per second tick
  connection.ts      one WebTransport session: datagrams and the stream
  lossyRelay.ts      UDP relay with SIMULATED loss and delay
  certificate.ts     short-lived ECDSA certificate and its hash
  httpServer.ts      page, /health, slider API
  config.ts, log.ts
web/src/
  App.tsx            join screen and page layout
  laneClient.ts      one WebTransport connection in the browser
  LaneView.tsx       one arena with its numbers
  ControlPanel.tsx   sliders, bots, scores
  drawArena.ts, useMovementKeys.ts, styles.css
scripts/
  measureLoss.ts     npm run demo:loss
  laneProbe.ts       a player without a screen, for tests and measuring
  browserCheck.ts    npm run test:browser
tests/               unit tests and the failure case
docs/                concept, speech, demo plan, LinkedIn post
```

## Why these tools

- **[@fails-components/webtransport](https://github.com/fails-components/webtransport)** 1.6.14: Node.js has no built-in WebTransport server. This library uses Google's QUIC code (quiche), had a release in December 2026, and has ready binaries for Windows, macOS and Linux. So Go or Python was not needed.
- **selfsigned**: makes the ECDSA certificate, so you do not need OpenSSL.
- Node.js runs the TypeScript files of the server directly. There is no build step for the server.

## Known limits

- **Chrome is the browser for this demo.** It was tested with Chromium 159. Firefox and Safari have WebTransport too, but this project was not tested there. There is no WebSocket fallback, on purpose.
- **Your own player reacts late.** You see it after the network delay plus 150 ms of interpolation. Real games add *client-side prediction*. It is left out to keep the code small.
- **Local only.** Everything listens on 127.0.0.1. For friends on other computers you need a real domain and a normal certificate.
- **Random loss is a simple model.** Real networks often lose packets in groups. The relay also gives every packet the same delay.
- **The loss slider is for everyone.** All open windows share the same simulated network.
- If a browser disappears without saying goodbye, its player stays for a few seconds, until the server notices.
- No login, no saved scores, one arena, one server.

## Read more

- [docs/CONCEPT.md](docs/CONCEPT.md) - WebTransport from zero
- [docs/DEMO.md](docs/DEMO.md) - recording plan
- [docs/SPEECH.md](docs/SPEECH.md) - what I say in the video
- [docs/LINKEDIN_POST.md](docs/LINKEDIN_POST.md) - the post
