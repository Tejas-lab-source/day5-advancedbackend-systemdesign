# Recording plan

Browser: **Google Chrome**. Screen: 1920 x 1080. Length: about 1.5 minutes.

## Before recording

1. Install and start:

   ```bash
   npm ci
   ```

   ```bash
   npm start
   ```

2. Open http://localhost:8080 in Chrome. Press **F11** (Windows, Linux) or **Ctrl+Cmd+F** (macOS) for full screen.
3. Check that both arenas and the three control boxes are visible together. If not, zoom out with Ctrl and minus (Cmd and minus on macOS).
4. Choose the theme with **Light / dark**. Light is easier to read on a phone.
5. Press **Play**, then **Add 3 bots**. Set simulated loss to 0% and simulated delay to 60 ms.
6. Practise the failure one time: **Break the network (30%)**, wait 10 seconds, **Heal it (0%)**, wait 10 seconds.
7. For log lines on video, put the terminal in a second window with large text.
8. Close other tabs and heavy programs. Turn off notifications.
9. Reload the page and join again, so the numbers start at zero.

## Recording

| Time | On screen | Speech line |
|---|---|---|
| 0:00 - 0:07 | Both arenas, 3 bots moving, loss 0% | "When you play an online game on bad Wi-Fi..." |
| 0:07 - 0:26 | Move your player with WASD and take a coin | "Think of a friend who tells you about a football match..." |
| 0:26 - 0:34 | Point the mouse at the title **Datagrams**, then at **One ordered stream** | "WebTransport gives the browser both." |
| 0:34 - 0:48 | Take one more coin. Point at **Scores (reliable stream)** | "I built a small multiplayer game with Node and React." |
| 0:48 - 0:55 | Point at the left arena, then the right arena | "Here you see the same game twice." |
| 0:55 - 1:14 | Click **Break the network (30%)** on "Now I drop". Wait for the red **FROZEN** badge. Then point at **Time frozen** on both sides | "Now I drop thirty percent of the packets." |
| 1:14 - 1:24 | Click **Heal it (0%)**. Both sides become smooth again | "With many players, you can't send everything to everyone." |
| 1:24 - 1:31 | Leave both arenas moving | "What I learned is one simple question." |

Optional: after the speech, show the terminal for 3 seconds. Look for the `[SIMULATED-LOSS]`, `[STATS]` and `[FREEZE]` lines.

The first freeze normally comes within a few seconds, but loss is random. If you speak faster than the freeze comes, make a short pause.

## If something goes wrong

| Problem | What to do |
|---|---|
| "Could not open the WebTransport connection" | Check that `npm start` is still running. Turn off a VPN or a firewall that blocks UDP on localhost |
| "Connection closed" | Press **Reload** and join again. If you restarted the server or ran `npm run cert`, a reload is always needed |
| "This browser has no WebTransport" | Update Chrome. Use `http://localhost:8080` and not an IP address of your network |
| `EADDRINUSE` in the terminal | Another program uses the port. Stop the old server, or change the port in `.env` |
| The certificate is refused | Run `npm run cert`, restart the server, reload the page |
| The freeze is too small | Move simulated loss to 40%, or simulated delay to 100 ms |
| The left side also stops too often | Go back to 30% loss. Above that, many datagrams in a row can be lost |
| Both sides are slow, even at 0% loss | The laptop is busy. Close other programs. Plug in the charger |
| My keys do nothing | Click on an empty part of the page once |
| Everything fails on recording day | Run `npm run demo:loss` and record the table in the terminal. It shows the same effect without a browser |
