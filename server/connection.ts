// One WebTransport session = one QUIC connection from one browser view.
import type { WebTransportSession } from '@fails-components/webtransport'
import {
  decodeInput, decodeJson, encodeFrame, encodeJsonFrame, encodeSnapshot, FrameKind, FrameReader,
  type ClientMessage, type GameEvent, type Input, type Lane, type Snapshot,
} from '../shared/protocol.ts'

export type ConnectionHandlers = {
  onMessage: (message: ClientMessage) => void
  onInput: (input: Input) => void
}

export class Connection {
  lane: Lane = 'datagram'
  private readonly session: WebTransportSession
  private readonly datagrams: WritableStreamDefaultWriter<Uint8Array>
  private stream?: WritableStreamDefaultWriter<Uint8Array>

  constructor(session: WebTransportSession) {
    this.session = session
    this.datagrams = session.datagrams.createWritable().getWriter()
  }

  /** Runs until the browser leaves. */
  async run(handlers: ConnectionHandlers) {
    const readingDatagrams = this.readDatagrams(handlers)
    const readingStream = this.readStream(handlers)
    await Promise.race([this.session.closed, Promise.all([readingDatagrams, readingStream])])
  }

  /** Must arrive: joins, scores, coins. QUIC sends it again if a packet is lost. */
  sendEvent(event: GameEvent) {
    this.stream?.write(encodeJsonFrame(event)).catch(ignoreClosed)
  }

  /** May get lost: a newer position comes in 50 ms anyway. */
  sendSnapshot(snapshot: Snapshot) {
    const bytes = encodeSnapshot(snapshot)
    if (this.lane === 'datagram') {
      this.datagrams.write(bytes).catch(ignoreClosed)
    } else {
      // The comparison lane: positions wait in the same ordered queue as everything else.
      this.stream?.write(encodeFrame(FrameKind.position, bytes)).catch(ignoreClosed)
    }
  }

  close(reason: string) {
    try {
      this.session.close({ closeCode: 0, reason })
    } catch {
      // It was already closed.
    }
  }

  private async readDatagrams({ onInput }: ConnectionHandlers) {
    for await (const bytes of this.session.datagrams.readable) {
      if (bytes.length === 6) onInput(decodeInput(bytes))
    }
  }

  private async readStream({ onMessage, onInput }: ConnectionHandlers) {
    // The browser opens exactly one two-way stream.
    const { value: stream } = await this.session.incomingBidirectionalStreams.getReader().read()
    if (!stream) return
    this.stream = stream.writable.getWriter()
    const frames = new FrameReader()
    for await (const chunk of stream.readable) {
      for (const { kind, payload } of frames.push(chunk)) {
        if (kind === FrameKind.json) onMessage(decodeJson<ClientMessage>(payload))
        else if (kind === FrameKind.position && payload.length === 6) onInput(decodeInput(payload))
      }
    }
  }
}

// Writing to a browser that just left is normal. run() ends for that connection and cleans up.
function ignoreClosed() {}
