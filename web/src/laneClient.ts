// One WebTransport connection and the game as seen through it. No React and no drawing here.
import { FreezeMeter } from '../../shared/freezeMeter.ts'
import {
  decodeJson, decodeSnapshot, encodeFrame, encodeInput, encodeJsonFrame, FrameKind, FrameReader,
  type ClientMessage, type Coin, type GameEvent, type Input, type Lane, type PlayerInfo, type SimulatedNetwork,
} from '../../shared/protocol.ts'
import { INTERPOLATION_DELAY_MS, SnapshotBuffer, type Sample, type ServerClock } from '../../shared/snapshotBuffer.ts'

export type ConnectionInfo = { url: string; certificateHash: string }
export type LaneStatus = 'connecting' | 'open' | 'full' | 'closed'

const WORTH_REPORTING_MS = 250

export class LaneClient {
  status: LaneStatus = 'connecting'
  playerId = 0
  players = new Map<number, PlayerInfo>()
  coins = new Map<number, Coin>()
  network: SimulatedNetwork | null = null
  readonly buffer = new SnapshotBuffer()
  readonly meter = new FreezeMeter()
  readonly lane: Lane
  private readonly clock: ServerClock
  private readonly transport: WebTransport
  private stream?: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>
  private datagrams?: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>

  /** Both lanes share one clock, so both are judged by the same time. */
  constructor(info: ConnectionInfo, lane: Lane, clock: ServerClock) {
    this.lane = lane
    this.clock = clock
    this.transport = new WebTransport(info.url, {
      // Our certificate is self-made. The browser accepts it only because we name its exact hash.
      serverCertificateHashes: [{ algorithm: 'sha-256', value: base64ToBytes(info.certificateHash) }],
      // Refuse any connection that cannot carry datagrams.
      requireUnreliable: true,
    })
    const markClosed = () => {
      if (this.status !== 'full') this.status = 'closed'
    }
    this.transport.closed.then(markClosed, markClosed)
  }

  async join(token: string, name: string) {
    await this.transport.ready
    const stream = await this.transport.createBidirectionalStream()
    this.stream = stream.writable.getWriter()
    this.datagrams = openDatagramWriter(this.transport)
    this.send({ type: 'hello', token, name, lane: this.lane })
    this.readStream(stream.readable).catch(ignoreClosed)
    this.readDatagrams().catch(ignoreClosed)
  }

  /** Reliable: for things that must arrive. */
  send(message: ClientMessage) {
    this.stream?.write(copy(encodeJsonFrame(message))).catch(ignoreClosed)
  }

  /** The direction I hold. In the datagram lane a lost input is replaced by the next one 50 ms later. */
  sendInput(input: Input) {
    const bytes = encodeInput(input)
    if (this.lane === 'datagram') this.datagrams?.write(copy(bytes)).catch(ignoreClosed)
    else this.stream?.write(copy(encodeFrame(FrameKind.position, bytes))).catch(ignoreClosed)
  }

  /** What to draw now. Call once per screen frame. */
  nextFrame(now: number): Sample {
    const serverTime = this.clock.serverTime(now)
    if (serverTime === null || this.buffer.received === 0) return { positions: [], frozen: false }
    const sample = this.buffer.sample(serverTime - INTERPOLATION_DELAY_MS)
    const endedFreezeMs = this.meter.update(now, sample.frozen)
    if (endedFreezeMs !== null && endedFreezeMs >= WORTH_REPORTING_MS) this.send({ type: 'froze', ms: endedFreezeMs })
    return sample
  }

  private onSnapshot(bytes: Uint8Array) {
    const snapshot = decodeSnapshot(bytes)
    this.clock.observe(snapshot.tick, performance.now())
    this.buffer.add(snapshot) // ignores it when a newer one is already here
  }

  private async readDatagrams() {
    const reader = this.transport.datagrams.readable.getReader()
    for (let next = await reader.read(); !next.done; next = await reader.read()) this.onSnapshot(next.value)
  }

  private async readStream(readable: ReadableStream<Uint8Array>) {
    const frames = new FrameReader()
    const reader = readable.getReader()
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      for (const { kind, payload } of frames.push(next.value)) {
        if (kind === FrameKind.position) this.onSnapshot(payload)
        else this.onEvent(decodeJson<GameEvent>(payload))
      }
    }
  }

  private onEvent(event: GameEvent) {
    switch (event.type) {
      case 'welcome':
        this.status = 'open'
        this.playerId = event.playerId
        this.players = new Map(event.players.map((p) => [p.id, p]))
        this.coins = new Map(event.coins.map((c) => [c.id, c]))
        this.network = event.network
        break
      case 'joined':
        this.players.set(event.player.id, event.player)
        break
      case 'left':
        this.players.delete(event.playerId)
        break
      case 'coin': {
        const player = this.players.get(event.playerId)
        if (player) player.score = event.score
        this.coins.delete(event.takenCoinId)
        this.coins.set(event.newCoin.id, event.newCoin)
        break
      }
      case 'network':
        this.network = event.network
        break
      case 'full':
        this.status = 'full'
        break
    }
  }
}

/** The standard moved from "datagrams.writable" to "datagrams.createWritable()". Browsers have one or both. */
function openDatagramWriter(transport: WebTransport) {
  const datagrams = transport.datagrams as WebTransportDatagramDuplexStream & {
    createWritable?: () => WritableStream<Uint8Array<ArrayBuffer>>
  }
  return (datagrams.createWritable?.() ?? datagrams.writable).getWriter()
}

function base64ToBytes(text: string) {
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
}

// TypeScript wants a plain ArrayBuffer for the browser API. The messages are tiny, so a copy is fine.
function copy(bytes: Uint8Array) {
  return new Uint8Array(bytes)
}

// When the connection ends, "closed" already updates the status.
function ignoreClosed() {}
