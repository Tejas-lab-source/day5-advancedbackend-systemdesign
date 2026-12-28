// Connects the game rules to the network: accepts sessions, runs the tick, sends the results.
import '@fails-components/webtransport-transport-http3-quiche'
import { randomBytes } from 'node:crypto'
import { Http3Server, type WebTransportSession } from '@fails-components/webtransport'
import { TICK_MS, type ClientMessage, type GameEvent, type SimulatedNetwork } from '../shared/protocol.ts'
import type { Certificate } from './certificate.ts'
import { HOST } from './config.ts'
import { Connection } from './connection.ts'
import { Game } from './game.ts'
import { log } from './log.ts'
import { LossyRelay } from './lossyRelay.ts'

/** A person at a browser. The page opens two connections (one per lane) for the same person. */
type Guest = { playerId: number; name: string; connections: Set<Connection> }

export class GameServer {
  readonly game = new Game()
  readonly relay: LossyRelay
  private readonly http3: Http3Server
  private readonly guests = new Map<string, Guest>()
  private timer?: NodeJS.Timeout
  private stopped = false

  constructor(certificate: Certificate, webTransportPort: number, network: SimulatedNetwork) {
    // Http3Server only speaks HTTP/3 over UDP. There is no WebSocket or HTTP/2 fallback.
    this.http3 = new Http3Server({
      host: HOST,
      port: webTransportPort,
      secret: randomBytes(32).toString('hex'),
      cert: certificate.cert,
      privKey: certificate.key,
      defaultDatagramsReadableMode: 'bytes',
    })
    this.relay = new LossyRelay(HOST, webTransportPort, network)
  }

  get connectionCount(): number {
    return [...this.guests.values()].reduce((sum, guest) => sum + guest.connections.size, 0)
  }

  async start(relayPort: number): Promise<number> {
    this.http3.startServer()
    await this.http3.ready
    void this.acceptSessions()
    this.runTicks()
    return this.relay.start(relayPort)
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.relay.stop()
    this.http3.stopServer()
  }

  setNetwork(network: SimulatedNetwork) {
    this.relay.network = { ...network }
    log('SIMULATED-LOSS', `relay now drops ${network.lossPercent}% of UDP packets, delay ${network.delayMs} ms each way`)
    this.broadcast({ type: 'network', network })
  }

  // ---------- The tick ----------

  private runTicks() {
    // Plan each tick from the start time. A plain setInterval slowly drifts away.
    const startedAt = performance.now() - this.game.tick * TICK_MS
    const next = () => {
      if (this.stopped) return
      while (performance.now() - startedAt >= (this.game.tick + 1) * TICK_MS) this.runOneTick()
      const waitMs = startedAt + (this.game.tick + 1) * TICK_MS - performance.now()
      this.timer = setTimeout(next, Math.max(0, waitMs))
    }
    next()
  }

  private runOneTick() {
    for (const event of this.game.step()) {
      this.broadcast(event)
      if (event.type === 'coin') {
        log('GAME', `tick ${this.game.tick}: player ${event.playerId} took a coin, score ${event.score} (reliable stream)`)
      }
    }
    const snapshot = this.game.snapshot()
    for (const connection of this.connections()) connection.sendSnapshot(snapshot)
  }

  // ---------- Sessions ----------

  private async acceptSessions() {
    for await (const session of this.http3.sessionStream('/game')) {
      this.serve(session).catch((error) => log('ERROR', `session ended: ${error?.message ?? error}`))
    }
  }

  private async serve(session: WebTransportSession) {
    await session.ready
    const connection = new Connection(session)
    let token = ''
    try {
      await connection.run({
        onInput: (input) => {
          const guest = this.guests.get(token)
          if (guest) this.game.applyInput(guest.playerId, input)
        },
        onMessage: (message) => {
          if (message.type === 'hello' && !token) token = this.welcome(connection, message)
          else if (token) this.handleMessage(message, token, connection)
        },
      })
    } finally {
      this.goodbye(connection, token)
      connection.close('done') // also ends a session that sent us nonsense
    }
  }

  private welcome(connection: Connection, hello: Extract<ClientMessage, { type: 'hello' }>): string {
    connection.lane = hello.lane === 'ordered-stream' ? 'ordered-stream' : 'datagram'
    let guest = this.guests.get(hello.token)
    if (!guest) {
      const name = String(hello.name).slice(0, 16) || 'Player'
      const player = this.join(name)
      if (!player) {
        connection.sendEvent({ type: 'full' })
        return ''
      }
      guest = { playerId: player.id, name, connections: new Set() }
      this.guests.set(hello.token, guest)
    }
    connection.sendEvent({
      type: 'welcome',
      playerId: guest.playerId,
      players: this.game.playerList(),
      coins: this.game.coinList(),
      network: this.relay.network,
    })
    guest.connections.add(connection)
    log('WEBTRANSPORT', `HTTP/3 session open: "${guest.name}" receives positions by ${connection.lane}`)
    return hello.token
  }

  private handleMessage(message: ClientMessage, token: string, connection: Connection) {
    if (message.type === 'add-bot') this.join('Bot', true)
    else if (message.type === 'remove-bots') this.removeBots()
    else if (message.type === 'froze') {
      const name = this.guests.get(token)?.name
      log('FREEZE', `"${name}" saw ${connection.lane} stand still for ${Math.round(message.ms)} ms (measured in the browser)`)
    }
  }

  private goodbye(connection: Connection, token: string) {
    const guest = this.guests.get(token)
    if (!guest) return
    guest.connections.delete(connection)
    log('WEBTRANSPORT', `session closed: "${guest.name}" (${connection.lane})`)
    if (guest.connections.size > 0) return
    this.guests.delete(token)
    this.leave(guest.playerId)
  }

  // ---------- Players ----------

  private join(name: string, bot = false) {
    // A real person is more important than a bot when the arena is full.
    const player = this.game.join(name, bot) ?? (!bot && this.removeOneBot() ? this.game.join(name) : null)
    if (!player) return null
    if (bot) player.name = `Bot ${player.id}`
    log('GAME', `"${player.name}" joined as player ${player.id}`)
    this.broadcast({ type: 'joined', player })
    return player
  }

  private leave(playerId: number) {
    this.game.leave(playerId)
    this.broadcast({ type: 'left', playerId })
    log('GAME', `player ${playerId} left`)
  }

  private removeOneBot(): boolean {
    const bot = this.game.playerList().find((p) => p.bot)
    if (bot) this.leave(bot.id)
    return bot !== undefined
  }

  private removeBots() {
    while (this.removeOneBot());
  }

  private *connections() {
    for (const guest of this.guests.values()) yield* guest.connections
  }

  private broadcast(event: GameEvent) {
    for (const connection of this.connections()) connection.sendEvent(event)
  }
}
