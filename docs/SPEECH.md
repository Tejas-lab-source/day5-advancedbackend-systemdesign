# Speech

Word count: 224 words (about 1.5 minutes)

When you play an online game on bad Wi-Fi, everybody freezes, and then everybody jumps. Why does that happen?

Think of a friend who tells you about a football match on the phone. The line is bad, and you miss one sentence. You don't want the old sentence again. You want to know where the ball is now. But if there is a goal, you must hear it.

WebTransport gives the browser both. Datagrams are fast messages that may get lost. Streams always arrive, in the right order.

I built a small multiplayer game with Node and React. The server updates the game twenty times per second, and it decides everything. Player positions go as datagrams. Scores go on a reliable stream.

Here you see the same game twice. On the left, datagrams. On the right, everything on one ordered stream.

Now I drop thirty percent of the packets. The loss is simulated, but the packets are really gone. The right side freezes, and then it jumps, because it waits for old packets. The left side keeps moving, and the scores still arrive.

With many players, you can't send everything to everyone. Each game lives on one server, and you send only what is near the player.

What I learned is one simple question. If this message gets lost, do I still need it?

## 30-second version

Word count: 89 words

Why do online games freeze and then jump? Often, new positions are waiting for one old, lost packet.

I built a small multiplayer game with WebTransport. Positions go as datagrams, so a lost one is simply forgotten. Scores go on a reliable stream, so they always arrive.

Here I drop thirty percent of the packets. This is simulated loss. The ordered stream on the right freezes and jumps. The datagrams on the left keep moving.

So the question is: if this message gets lost, do I still need it?
