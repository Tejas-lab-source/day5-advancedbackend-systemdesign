🚀 Day 05/21 (Advanced Backend & System Design) — WebTransport → Multiplayer Game State

Problem:
In an online game, one lost packet can freeze everybody on the screen.
With one ordered stream, new positions must wait for the lost old one.

Ordered stream: 4 → ❌5 → [6 7 8 wait] → freeze → jump
Datagrams: 4 → ❌5 → 6 → 7 → 8 → keeps moving

The concept:
1. WebTransport runs on HTTP/3, and HTTP/3 runs on QUIC over UDP.
2. One connection gives two ways to send: datagrams (may get lost) and streams (always in order).
3. Positions go as datagrams. A newer position replaces the old one, so nobody sends the old one again.
4. Joins, scores and coins go on a reliable stream. They must arrive.
5. It is not always faster than WebSocket. With no packet loss, both sides of my demo look the same.

Definitions:
• Head-of-line blocking: one lost packet blocks the newer ones behind it.
• Authoritative server: the server decides positions and scores. The browser sends only inputs.
• Tick rate: how often the server updates the game. Here, 20 times per second.
• Interpolation: drawing smoothly between two known positions.

The Project:
A small arena for 2 to 8 players and bots, built with Node.js, TypeScript and React. The same game is shown twice, side by side: datagrams on the left, one ordered stream on the right. A small UDP relay drops real QUIC packets, so I can simulate a bad network with a slider.

One measured run with 30% simulated loss, 60 ms delay each way, 15 seconds:
• Ordered stream: frozen 62% of the time, longest freeze 1515 ms
• Datagrams: frozen 4% of the time, longest freeze 149 ms

Real logs:
[WEBTRANSPORT] HTTP/3 session open: "Tejas" receives positions by datagram
[WEBTRANSPORT] HTTP/3 session open: "Tejas" receives positions by ordered-stream
[GAME] tick 143: player 2 took a coin, score 6 (reliable stream)
[SIMULATED-LOSS] relay now drops 30% of UDP packets, delay 60 ms each way
[STATS] last 5 s: relay dropped 185 of 596 UDP packets (simulated loss 30%)
[FREEZE] "Tejas" saw ordered-stream stand still for 905 ms (measured in the browser)

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day5-advancedbackend-systemdesign

#WebTransport #HTTP3 #QUIC #BackendDevelopment #SystemDesign #NodeJS
