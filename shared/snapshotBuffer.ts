import { TICK_MS, type Position, type Snapshot } from './protocol.ts'

/** We draw the game this far in the past, so there is usually a newer snapshot to move towards. */
export const INTERPOLATION_DELAY_MS = 150
const CLOCK_WINDOW_MS = 3000

/**
 * Guesses "what time is it on the server?" from arriving ticks.
 * The fastest packet of the last 3 seconds is the best guess, because the others were delayed.
 */
export class ServerClock {
  private samples: { at: number; offset: number }[] = []

  observe(tick: number, now: number) {
    this.samples.push({ at: now, offset: now - tick * TICK_MS })
    this.samples = this.samples.filter((s) => now - s.at < CLOCK_WINDOW_MS)
  }

  /** Server game time in ms, or null before the first snapshot. */
  serverTime(now: number): number | null {
    if (this.samples.length === 0) return null
    return now - Math.min(...this.samples.map((s) => s.offset))
  }
}

export type Sample = { positions: Position[]; frozen: boolean }

/** Keeps recent snapshots, ignores old ones, and blends between two of them. */
export class SnapshotBuffer {
  private snapshots: Snapshot[] = []
  private firstTick = 0
  received = 0
  ignoredOld = 0

  get newestTick(): number {
    return this.snapshots.at(-1)?.tick ?? 0
  }

  /** Ticks that were sent but never used: lost on the way, or arrived too late. */
  get missing(): number {
    if (this.received === 0) return 0
    return this.newestTick - this.firstTick + 1 - this.received
  }

  /** Returns false when the snapshot is older than what we already have. */
  add(snapshot: Snapshot): boolean {
    if (this.snapshots.length > 0 && snapshot.tick <= this.newestTick) {
      this.ignoredOld++
      return false
    }
    if (this.received === 0) this.firstTick = snapshot.tick
    this.received++
    this.snapshots.push(snapshot)
    if (this.snapshots.length > 60) this.snapshots.shift()
    return true
  }

  /** Positions to draw at a server time. "frozen" means we ran out of news and must stand still. */
  sample(time: number): Sample {
    const newest = this.snapshots.at(-1)
    if (!newest) return { positions: [], frozen: true }
    if (time >= newest.tick * TICK_MS) {
      return { positions: newest.positions, frozen: time > newest.tick * TICK_MS }
    }

    const nextIndex = this.snapshots.findIndex((s) => s.tick * TICK_MS > time)
    const next = this.snapshots[nextIndex]!
    const previous = this.snapshots[nextIndex - 1]
    if (!previous) return { positions: next.positions, frozen: false }

    const progress = (time - previous.tick * TICK_MS) / ((next.tick - previous.tick) * TICK_MS)
    const positions = next.positions.map((to) => {
      const from = previous.positions.find((p) => p.id === to.id) ?? to
      return { id: to.id, x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress }
    })
    return { positions, frozen: false }
  }
}
