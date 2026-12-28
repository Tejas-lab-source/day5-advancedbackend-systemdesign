// A player without a screen: a real WebTransport client in Node, used by the loss
// measurement and by the tests. It uses the same buffer, clock and freeze meter as the browser.
import '@fails-components/webtransport-transport-http3-quiche'
import { quicheLoaded, WebTransport } from '@fails-components/webtransport'
import { FreezeMeter } from '../shared/freezeMeter.ts'
import {
  decodeJson, decodeSnapshot, encodeJsonFrame, FrameKind, FrameReader,
  type ClientMessage, type GameEvent, type Lane,
} from '../shared/protocol.ts'
import { INTERPOLATION_DELAY_MS, ServerClock, SnapshotBuffer } from '../shared/snapshotBuffer.ts'

export class LaneProbe {
  readonly buffer = new SnapshotBuffer()
  readonly clock = new ServerClock()
  readonly events: GameEvent[] = []
  meter = new FreezeMeter()
  private readonly transport: InstanceType<typeof WebTransport>
  private writer?: WritableStreamDefaultWriter<Uint8Array>
  private timer?: NodeJS.Timeout
  private readonly lane: Lane

  private constructor(url: string, hash: string, lane: Lane) {
    this.lane = lane
    this.transport = new WebTransport(url, {
      serverCertificateHashes: [{ algorithm: 'sha-256', value: Buffer.from(hash, 'base64') }],
    })
    this.transport.closed.catch(() => {})
  }

  static async open(url: string, hash: string, lane: Lane, token: string): Promise<LaneProbe> {
    await quicheLoaded
    const probe = new LaneProbe(url, hash, lane)
    await probe.transport.ready
    const stream = await probe.transport.createBidirectionalStream()
    probe.writer = stream.writable.getWriter()
    void probe.readStream(stream.readable).catch(() => {})
    void probe.readDatagrams().catch(() => {})
    probe.send({ type: 'hello', token, name: 'Probe', lane })
    probe.timer = setInterval(() => probe.drawFrame(), 1000 / 60) // pretend to be a 60 fps screen
    return probe
  }

  send(message: ClientMessage) {
    this.writer?.write(encodeJsonFrame(message)).catch(() => {})
  }

  async sendDatagram(bytes: Uint8Array) {
    await this.transport.datagrams.createWritable().getWriter().write(bytes)
  }

  close() {
    clearInterval(this.timer)
    this.transport.close({ closeCode: 0, reason: 'done' })
  }

  private drawFrame() {
    const now = performance.now()
    const serverTime = this.clock.serverTime(now)
    if (serverTime === null) return
    this.meter.update(now, this.buffer.sample(serverTime - INTERPOLATION_DELAY_MS).frozen)
  }

  private onSnapshot(bytes: Uint8Array) {
    const snapshot = decodeSnapshot(bytes)
    this.clock.observe(snapshot.tick, performance.now())
    this.buffer.add(snapshot)
  }

  private async readDatagrams() {
    for await (const bytes of this.transport.datagrams.readable) this.onSnapshot(bytes)
  }

  private async readStream(readable: AsyncIterable<Uint8Array>) {
    const frames = new FrameReader()
    for await (const chunk of readable) {
      for (const { kind, payload } of frames.push(chunk)) {
        if (kind === FrameKind.position) this.onSnapshot(payload)
        else this.events.push(decodeJson<GameEvent>(payload))
      }
    }
  }

  summary() {
    const { longestMs, totalFrozenMs, totalMs } = this.meter
    return {
      lane: this.lane,
      snapshotsUsed: this.buffer.received,
      snapshotsMissing: this.buffer.missing,
      frozenPercent: Number(((totalFrozenMs / totalMs) * 100).toFixed(1)),
      longestFreezeMs: Math.round(longestMs),
    }
  }
}
