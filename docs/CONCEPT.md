# WebTransport, from zero

## 1. The problem

You watch a football match with a friend on the phone. Your friend tells you where the ball is, all the time: "left side... middle... near the goal!"

The line is bad and you miss one sentence. What do you want?

- **A:** The friend stops, repeats the old sentence, and only then continues. Now everything you hear is late.
- **B:** The friend just tells you where the ball is **now**.

For the ball position you want B. The old position is useless.

But if your friend says "Goal! It is 2-1", you must not miss it. For the score you want A.

An online game has the same two kinds of data:

| Data | Example | If one message is lost |
|---|---|---|
| Position | "player 3 is at x=410, y=220" | Forget it. A newer one comes in 50 ms |
| Event | "player 3 took a coin, score 8" | Must arrive, or the score is wrong |

A WebSocket gives you only A, for everything. That is the problem.

## 2. The simple idea

WebTransport is a browser API. It opens **one connection** to a server and gives you **two ways to send**:

1. **Datagrams**: small, fast messages. They may get lost.
2. **Streams**: every byte arrives, in the right order.

Send positions as datagrams. Send scores on a stream.

## 3. How it works, step by step

### The words you need

- **Packet**: a small piece of data that travels through the network. Networks sometimes lose packets.
- **UDP**: a very simple way to send packets. No promise that they arrive, and no promise about the order.
- **TCP**: a way to send bytes with a promise: all of them arrive, in order. It sends lost packets again. WebSocket normally runs on TCP.
- **QUIC**: a newer transport, built on top of UDP. It adds encryption (TLS 1.3), sends lost stream data again, and can carry many streams in one connection.
- **HTTP/3**: the newest version of HTTP. It runs on QUIC instead of TCP.
- **WebTransport**: starts as an HTTP/3 request, and then lets your code use QUIC streams and datagrams.

The layers look like this:

```text
your game messages
WebTransport        datagrams and streams for JavaScript
HTTP/3              opens the session
QUIC + TLS 1.3      encryption, streams, sending again
UDP                 plain packets
```

### Datagrams and streams

| | Datagram | Stream |
|---|---|---|
| Does it arrive? | Maybe | Yes, while the connection lives |
| Order | No promise | Always in order inside one stream |
| After a loss | Not sent again | QUIC sends it again |
| Size | Must fit in one packet, about 1,200 bytes | No limit |
| Message borders | Kept. One write is one message | Not kept. It is a line of bytes, so you must mark the borders |
| Good for | Positions, voice, live sensor values | Scores, chat, files |

Both are encrypted. Both must also respect **congestion control**: QUIC slows down when the network is too full. So datagrams are not "free".

### Head-of-line blocking

This is the most important word of today.

A stream must deliver bytes in order. Packet 5 is lost. Packets 6, 7 and 8 are already on your computer. But the stream may not give them to you before packet 5 is there. They wait in line behind it. This is **head-of-line blocking**: the first one in the line blocks everybody behind it.

```text
sent:       4   5   6   7   8
arrived:    4   X   6   7   8
stream:     4   ... waiting for 5 ...   5 6 7 8   <- freeze, then jump
datagrams:  4       6   7   8                     <- small gap, keeps going
```

In QUIC, a lost packet blocks only the streams that had data in it. Other streams continue. In TCP there is only one line, so everything waits.

### Why the newest position matters more than every position

Position 6 replaces position 5 completely. When position 6 is here, position 5 has no value. It is even harmful: time spent waiting for it makes the game late.

This works only if each message holds the **full value** ("x is 410") and not a **change** ("move 5 to the right"). If you lose a change, all later positions are wrong.

### Tick rate

The server does not calculate all the time. It works in steps, called **ticks**. We use 20 ticks per second, so one tick every 50 ms. In each tick the server moves the players, checks the coins, and sends the result. More ticks feel more exact, but cost more CPU and more network traffic.

### Authoritative server

**Authoritative** means: the server decides what is true. A browser only sends what the player wants: "I hold the right key". It never sends "I am at x=900" or "I have 50 points". So a cheater cannot teleport or invent points.

### Interpolation

The server sends 20 positions per second, but the screen draws about 60 pictures per second. If we draw only the received positions, players move in small jumps.

**Interpolation** means: calculate the points between two known positions. For this we draw the game a little in the past, 150 ms here. Then we usually have one older and one newer position, and we can move smoothly between them.

This also hides small losses. One lost datagram leaves a gap of 100 ms between two positions. We just draw a line over the gap.

### The full picture

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Relay (simulated loss)
  participant S as Game server
  B->>S: QUIC and TLS 1.3 handshake, then HTTP/3 CONNECT for WebTransport
  Note over B: checks the certificate hash
  B->>S: stream: hello, name
  S->>B: stream: welcome, players, coins
  loop 20 times per second
    B->>S: datagram: input number 41, "right"
    S->>S: tick: move, check coins
    S->>B: datagram: positions of tick 900
  end
  S--xR: datagram: positions of tick 901
  Note over R: dropped. Nobody sends it again
  S->>B: datagram: positions of tick 902
  Note over B: draws a line from 900 to 902
  S--xR: stream: player 3 took a coin
  Note over R: dropped
  S->>B: stream: QUIC sends the same data again
```

(In our project all packets go through the relay. The diagram shows it only where it drops something.)

## 4. How our code does it

### Open the connection: `web/src/laneClient.ts`

```ts
this.transport = new WebTransport(info.url, {
  serverCertificateHashes: [{ algorithm: 'sha-256', value: base64ToBytes(info.certificateHash) }],
  requireUnreliable: true,
})
```

WebTransport always needs TLS, also on localhost. `serverCertificateHashes` means: "trust exactly this certificate". The browser allows it only for ECDSA certificates that are valid for 14 days or less. `requireUnreliable` means: refuse a connection that cannot send datagrams.

### Choose the way to send: `server/connection.ts`

This is the heart of the project:

```ts
sendSnapshot(snapshot: Snapshot) {
  const bytes = encodeSnapshot(snapshot)
  if (this.lane === 'datagram') {
    this.datagrams.write(bytes).catch(ignoreClosed)
  } else {
    this.stream?.write(encodeFrame(FrameKind.position, bytes)).catch(ignoreClosed)
  }
}
```

Same bytes, same game, same tick. Only the way is different. We call the two ways **lanes**.

A **snapshot** is a message with the positions of all players at one tick. With 8 players it is 45 bytes.

### Ignore old packets: `shared/snapshotBuffer.ts`

Every snapshot carries its tick number. This is our **sequence number**: a number that only goes up.

```ts
if (this.snapshots.length > 0 && snapshot.tick <= this.newestTick) {
  this.ignoredOld++
  return false
}
```

UDP packets can arrive in the wrong order. Without this check a player could jump back.

### Draw between two positions: `shared/snapshotBuffer.ts`

```ts
const progress = (time - previous.tick * TICK_MS) / ((next.tick - previous.tick) * TICK_MS)
// ...
x: from.x + (to.x - from.x) * progress
```

If there is no newer snapshot, the player stands still. We call that "frozen", and `freezeMeter.ts` measures it. Both lanes use the same code and the same clock, so the comparison is fair.

### The server decides: `server/game.ts`

```ts
if (!player || input.seq <= player.lastInputSeq) return false
player.dx = input.dx
player.dy = input.dy
```

The browser can only change the direction. The server calculates position and score. The browser sends its direction 20 times per second, even if nothing changed. So a lost input is repaired by the next one. The arena that does not carry your keys sends a heartbeat with number 0. The server ignores it, but it keeps the connection alive under heavy loss. This was a real bug in this project. A test failed, and the reason was a quiet connection that QUIC had closed.

### Break the network: `server/lossyRelay.ts`

```ts
if (Math.random() * 100 < this.network.lossPercent) {
  this.dropped++
  return
}
```

The relay stands between the browser and the server and throws away UDP packets, in both directions. The packets are encrypted, so the relay does not know what is inside. What happens next is decided by QUIC.

### Our files in one table

| Topic | File |
|---|---|
| Message formats | `shared/protocol.ts` |
| Old packets, interpolation | `shared/snapshotBuffer.ts` |
| Game rules | `server/game.ts` |
| Tick loop, sessions | `server/gameServer.ts` |
| Datagram or stream | `server/connection.ts` |
| Simulated loss | `server/lossyRelay.ts` |
| Certificate | `server/certificate.ts` |

## 5. What happens when things fail

| Failure | What happens |
|---|---|
| One position datagram is lost | Nothing visible. Interpolation draws over the gap |
| Several in a row are lost | A short stop, then movement continues from the newest position |
| A packet with a score is lost | QUIC sends it again. The score comes a bit later, but it comes |
| A packet is lost in the ordered lane | All newer positions wait. The picture freezes, then jumps |
| A connection sends almost nothing while the loss is high | QUIC gets too few answers, thinks the network is dead, and closes the connection. So every connection sends a small **heartbeat** ("I am still here") 20 times per second |
| An old datagram arrives late | The sequence number is too low, so we ignore it |
| The browser closes | The session ends and the player leaves the arena |
| The browser disappears without a goodbye | The connection is closed after some seconds without an answer |
| The server stops | The page shows "Connection closed". There is no automatic reconnect here |
| The certificate is too old | The browser refuses. Restart the server, or run `npm run cert` first |
| The network blocks UDP | WebTransport over HTTP/3 cannot connect. A real product needs a plan B |

**Why does the freeze last so long?** The sender must first notice the loss. It learns this from the answers of the receiver, or from a timer. Then it sends the data again. This costs at least about one **round trip**: the time to the other side and back. With 60 ms each way that is 120 ms. With a lot of loss, the second try can also be lost, and QUIC waits longer before the next try. In our run with 30% simulated loss the longest freeze was 858 ms with the ordered stream, and 50 ms with datagrams. (Command: `npm run demo:loss`. Numbers change in every run.)

## 6. Many servers and many users

- **One game lives on one server.** All players of one arena must reach the same process, because the state is in its memory. A **matchmaker** (a service that chooses the server for you) sends the browser the right address.
- **More players means much more traffic.** With N players, each snapshot has N positions and goes to N people. That is N x N. The answer is **interest management**: send only what is near the player.
- **Send less.** Send small binary numbers instead of JSON. Send far players less often. Keep each datagram below about 1,200 bytes.
- **Load balancers must understand UDP.** Many know only TCP. QUIC connections have a **connection ID**, so a phone can change from Wi-Fi to mobile data without a new connection, if both sides support it. The load balancer must then use this ID, and not only the IP address.
- **Put servers near the players.** No protocol can remove distance.
- **Updates of the server are harder.** Connections live long. Let running games finish, and start new games on new servers.
- **Important events also go to a database or a queue**, outside the tick loop, so a crash does not lose the final score.

## 7. When to use it, and when not

**Use it when** old data has no value (games, live cursors, live sensors), or when you need several independent streams, or for low-latency audio and video together with WebCodecs.

**Do not use it when** every message matters and a small delay is fine (chat, notifications, dashboards). WebSocket or Server-Sent Events are simpler. For browser-to-browser calls, WebRTC is made for that.

| | WebTransport | WebSocket | WebRTC data channel |
|---|---|---|---|
| Runs on | HTTP/3, QUIC, UDP | HTTP upgrade, normally TCP | SCTP over DTLS over UDP |
| Messages that may be lost | Yes, datagrams | No | Yes, if you turn on this option |
| Reliable and ordered | Yes, streams | Yes, always | Yes, default |
| Many independent streams | Yes | No, one line for all | Yes, many channels |
| Head-of-line blocking | Only inside one stream | Yes, for everything | Only inside one ordered channel |
| Made for | Browser to server | Browser to server | Browser to browser |
| Setup | Easy API, TLS and HTTP/3 server needed | Easiest | Hardest: signaling, ICE, often STUN and TURN servers |
| Browser support | New. In all big browsers since 2026 | Everywhere, for many years | Everywhere, for many years |
| Works if UDP is blocked | No (over HTTP/3) | Yes | Sometimes, with a TURN server over TCP |

*Signaling* means: the two sides first exchange connection details through another server. *ICE, STUN and TURN* help two browsers find a way through home routers.

## 8. Common mistakes and wrong beliefs

1. **"WebTransport is always faster than WebSocket."** No. On a good network you may see no difference. In our demo with 0% loss both sides look the same.
2. **"Datagrams are just UDP in the browser."** No. They are encrypted, belong to a QUIC connection, and respect congestion control. You cannot send raw UDP from a web page.
3. **"QUIC removes head-of-line blocking."** Only between streams. Inside one stream it still exists. Our right arena shows exactly this, and it uses QUIC.
4. **"A datagram arrives in order."** No. Always add a sequence number.
5. **Sending changes in datagrams.** "+5 to the right" breaks after one loss. Send the full position.
6. **Sending scores in datagrams.** The score can be wrong forever.
7. **Reading a stream like messages.** A stream is only bytes. One read can hold half a message, or three. We put the length before each message (`FrameReader`).
8. **Trusting the browser.** Never accept a position or a score from the client.
9. **Using `serverCertificateHashes` for a public website.** It is for local tests and special cases. A normal website uses a normal certificate.
10. **Sending too much.** More datagrams on a full network cause more loss.

## 9. Eight interview questions

**1. What is WebTransport?**
A browser API for client-server communication over HTTP/3. One connection gives you reliable streams and unreliable datagrams.

**2. Why is it built on QUIC and not on TCP?**
TCP gives one ordered line of bytes. QUIC runs on UDP and has many independent streams, plus datagrams that are not sent again.

**3. What is head-of-line blocking?**
One lost packet blocks newer data that has already arrived, because the data must be delivered in order. In TCP it blocks everything. In QUIC it blocks only the affected streams.

**4. Why do you send positions as datagrams?**
A new position replaces the old one. Sending the old one again only adds delay.

**5. How do you handle datagrams in the wrong order?**
Each one has a sequence number, here the tick. If the number is not higher than the newest one, I ignore the packet.

**6. What does an authoritative server do?**
It calculates the true game state. Clients send only inputs, so they cannot invent positions or scores.

**7. What is interpolation, and what does it cost?**
Drawing between two known positions for smooth movement. The cost is delay: I draw the game 150 ms in the past.

**8. When would you still choose WebSocket?**
When every message matters and a small delay is fine, like chat. It is simpler, works on more old browsers and servers, and works when UDP is blocked.

## 10. Ten lines to read just before recording

1. Two kinds of data: positions get old, scores must arrive.
2. WebTransport is one connection with two ways to send: datagrams and streams.
3. It runs on HTTP/3, which runs on QUIC, which runs on UDP.
4. A lost datagram is not sent again. Lost stream data is.
5. A stream keeps the order, so one lost packet blocks the newer ones. That is head-of-line blocking.
6. The server runs 20 ticks per second and decides everything.
7. The browser sends only inputs, and draws smoothly between two positions.
8. The tick number is the sequence number. Old packets are ignored.
9. The loss is simulated by a relay that drops real UDP packets. The freeze is real QUIC behaviour.
10. It is not always faster than WebSocket. It wins when packets get lost and old data has no value.
