// Everything the browser and the server must agree on.
// Positions are binary (tiny, sent 20 times per second). Events are JSON (rare, easy to read).

export const TICK_RATE = 20
export const TICK_MS = 1000 / TICK_RATE
export const ARENA = { width: 1000, height: 600 }
export const PLAYER_RADIUS = 20
export const COIN_RADIUS = 11
export const MAX_PLAYERS = 8

/** Which way this connection receives positions. This is the whole experiment. */
export type Lane = 'datagram' | 'ordered-stream'

export type PlayerInfo = { id: number; name: string; bot: boolean; score: number }
export type Coin = { id: number; x: number; y: number }
export type Position = { id: number; x: number; y: number }

/** All positions at one tick. The tick number is also the sequence number. */
export type Snapshot = { tick: number; positions: Position[] }
/** The direction a player is holding right now. */
export type Input = { seq: number; dx: number; dy: number }
/**
 * "I am still here", sent when a connection has no real input. The server ignores it (seq 0 is always old).
 * Without it a quiet connection gets very few answers under heavy loss, and QUIC decides that
 * the network is dead and closes the connection.
 */
export const HEARTBEAT: Input = { seq: 0, dx: 0, dy: 0 }
export type SimulatedNetwork = { lossPercent: number; delayMs: number }

/** Server to browser, always on the reliable stream. */
export type GameEvent =
  | { type: 'welcome'; playerId: number; players: PlayerInfo[]; coins: Coin[]; network: SimulatedNetwork }
  | { type: 'joined'; player: PlayerInfo }
  | { type: 'left'; playerId: number }
  | { type: 'coin'; playerId: number; score: number; takenCoinId: number; newCoin: Coin }
  | { type: 'network'; network: SimulatedNetwork }
  | { type: 'full' }

/** Browser to server, always on the reliable stream. */
export type ClientMessage =
  | { type: 'hello'; token: string; name: string; lane: Lane }
  | { type: 'add-bot' }
  | { type: 'remove-bots' }
  | { type: 'froze'; ms: number }

// ---------- Binary positions ----------
// [tick: u32][player count: u8] then for each player [id: u8][x: u16][y: u16]
// 8 players = 45 bytes, so a snapshot always fits in one datagram (about 1,200 bytes).
const COORD_SCALE = 32 // keeps 1/32 pixel precision inside a 16-bit number

export function encodeSnapshot({ tick, positions }: Snapshot): Uint8Array {
  const bytes = new Uint8Array(5 + positions.length * 5)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, tick)
  view.setUint8(4, positions.length)
  positions.forEach((p, i) => {
    const at = 5 + i * 5
    view.setUint8(at, p.id)
    view.setUint16(at + 1, Math.round(p.x * COORD_SCALE))
    view.setUint16(at + 3, Math.round(p.y * COORD_SCALE))
  })
  return bytes
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const positions: Position[] = []
  for (let i = 0; i < view.getUint8(4); i++) {
    const at = 5 + i * 5
    positions.push({
      id: view.getUint8(at),
      x: view.getUint16(at + 1) / COORD_SCALE,
      y: view.getUint16(at + 3) / COORD_SCALE,
    })
  }
  return { tick: view.getUint32(0), positions }
}

// [seq: u32][dx: i8][dy: i8]
export function encodeInput({ seq, dx, dy }: Input): Uint8Array {
  const bytes = new Uint8Array(6)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, seq)
  view.setInt8(4, dx)
  view.setInt8(5, dy)
  return bytes
}

export function decodeInput(bytes: Uint8Array): Input {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { seq: view.getUint32(0), dx: Math.sign(view.getInt8(4)), dy: Math.sign(view.getInt8(5)) }
}

// ---------- Frames on a stream ----------
// A stream is one long line of bytes. It does not keep message borders like a datagram does,
// so we write [kind: u8][length: u16] before each message.
export const FrameKind = { json: 1, position: 2 } as const
export type Frame = { kind: number; payload: Uint8Array }

const MAX_FRAME_BYTES = 0xffff

export function encodeFrame(kind: number, payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_FRAME_BYTES) throw new Error('Frame is too large')
  const bytes = new Uint8Array(3 + payload.length)
  const view = new DataView(bytes.buffer)
  view.setUint8(0, kind)
  view.setUint16(1, payload.length)
  bytes.set(payload, 3)
  return bytes
}

export function encodeJsonFrame(message: GameEvent | ClientMessage): Uint8Array {
  return encodeFrame(FrameKind.json, new TextEncoder().encode(JSON.stringify(message)))
}

export function decodeJson<T>(payload: Uint8Array): T {
  return JSON.parse(new TextDecoder().decode(payload)) as T
}

/** Cuts a byte stream back into frames. A chunk may hold half a frame, or many frames. */
export class FrameReader {
  private rest = new Uint8Array(0)

  push(chunk: Uint8Array): Frame[] {
    const all = new Uint8Array(this.rest.length + chunk.length)
    all.set(this.rest)
    all.set(chunk, this.rest.length)

    const frames: Frame[] = []
    let at = 0
    while (all.length - at >= 3) {
      const length = (all[at + 1]! << 8) | all[at + 2]!
      if (all.length - at - 3 < length) break
      frames.push({ kind: all[at]!, payload: all.slice(at + 3, at + 3 + length) })
      at += 3 + length
    }
    this.rest = all.slice(at)
    return frames
  }
}
