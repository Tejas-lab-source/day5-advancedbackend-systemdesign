// A small UDP relay that plays the role of a bad network.
//
//   browser  <-- UDP -->  relay (4433)  <-- UDP -->  WebTransport server (4434)
//
// It really throws away QUIC packets. It cannot read them (they are encrypted), so it cannot
// treat datagrams and streams differently. What happens after a drop is decided by QUIC.
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram'
import type { SimulatedNetwork } from '../shared/protocol.ts'

const IDLE_MS = 60_000

type Link = { toServer: Socket; lastSeen: number }

export class LossyRelay {
  network: SimulatedNetwork
  forwarded = 0
  dropped = 0
  private readonly socket = createSocket('udp4')
  private readonly links = new Map<string, Link>()
  private readonly serverPort: number
  private readonly host: string
  private cleanup?: NodeJS.Timeout

  constructor(host: string, serverPort: number, network: SimulatedNetwork) {
    this.host = host
    this.serverPort = serverPort
    this.network = { ...network }
  }

  async start(port: number): Promise<number> {
    this.socket.on('message', (packet, from) => {
      const link = this.linkFor(from)
      link.lastSeen = Date.now()
      this.carry(() => link.toServer.send(packet, this.serverPort, this.host))
    })
    await new Promise<void>((resolve, reject) => {
      this.socket.once('error', reject)
      this.socket.bind(port, this.host, resolve)
    })
    this.cleanup = setInterval(() => this.closeIdleLinks(), 10_000)
    return this.socket.address().port
  }

  stop() {
    clearInterval(this.cleanup)
    for (const link of this.links.values()) link.toServer.close()
    this.links.clear()
    this.socket.close()
  }

  /** Every browser connection gets its own socket, so replies find the way back. */
  private linkFor(from: RemoteInfo): Link {
    const key = `${from.address}:${from.port}`
    const known = this.links.get(key)
    if (known) return known
    const link: Link = { toServer: createSocket('udp4'), lastSeen: Date.now() }
    link.toServer.on('message', (packet) => {
      this.carry(() => this.socket.send(packet, from.port, from.address))
    })
    // On Windows a closed peer shows up as an error here. QUIC handles lost peers by itself.
    link.toServer.on('error', () => {})
    this.links.set(key, link)
    return link
  }

  /** The simulated network: maybe drop the packet, otherwise deliver it a little later. */
  private carry(send: () => void) {
    if (Math.random() * 100 < this.network.lossPercent) {
      this.dropped++
      return
    }
    this.forwarded++
    setTimeout(() => {
      try {
        send()
      } catch {
        // The socket was closed while the packet was on its way. For UDP that is just a lost packet.
      }
    }, this.network.delayMs)
  }

  private closeIdleLinks() {
    for (const [key, link] of this.links) {
      if (Date.now() - link.lastSeen < IDLE_MS) continue
      link.toServer.close()
      this.links.delete(key)
    }
  }
}
