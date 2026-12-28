export const FREEZE_WINDOW_MS = 10_000
const PAUSED_MS = 1000

export type Freeze = { from: number; to: number }

/** Measures how long the picture stood still. Call update() once per drawn frame. */
export class FreezeMeter {
  private current: Freeze | null = null
  private recent: Freeze[] = []
  private lastUpdate: number | null = null
  totalFrozenMs = 0
  totalMs = 0
  longestMs = 0

  /** Returns the length of a freeze at the moment it ends, otherwise null. */
  update(now: number, frozen: boolean): number | null {
    let elapsed = this.lastUpdate === null ? 0 : now - this.lastUpdate
    this.lastUpdate = now
    if (elapsed > PAUSED_MS) {
      // Browsers stop drawing hidden tabs. That is not a network freeze, so do not count it.
      elapsed = 0
      this.current = null
    }
    this.totalMs += elapsed
    this.recent = this.recent.filter((f) => now - f.to < FREEZE_WINDOW_MS)

    if (frozen) {
      this.current ??= { from: now - elapsed, to: now }
      this.current.to = now
      this.totalFrozenMs += elapsed
      this.longestMs = Math.max(this.longestMs, this.currentMs())
      return null
    }
    if (!this.current) return null
    const ms = this.currentMs()
    this.recent.push(this.current)
    this.current = null
    return ms
  }

  /** How long the picture has been standing still right now. 0 means it is moving. */
  currentMs(): number {
    return this.current ? this.current.to - this.current.from : 0
  }

  /** Freezes of the last 10 seconds, so the numbers recover when the network does. */
  recentFreezes(): Freeze[] {
    return this.current ? [...this.recent, this.current] : this.recent
  }

  longestRecentMs(): number {
    return Math.max(0, ...this.recentFreezes().map((f) => f.to - f.from))
  }
}
