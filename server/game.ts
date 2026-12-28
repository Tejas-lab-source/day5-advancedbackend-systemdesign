// The rules of the game. No network code here, so it is easy to test.
// The server is the authority: a browser sends "I hold right", never "I am at x=500".
import {
  ARENA, COIN_RADIUS, MAX_PLAYERS, PLAYER_RADIUS, TICK_MS,
  type Coin, type GameEvent, type Input, type PlayerInfo, type Snapshot,
} from '../shared/protocol.ts'

const SPEED = 260 // pixels per second
const COIN_COUNT = 6

type Player = PlayerInfo & { x: number; y: number; dx: number; dy: number; lastInputSeq: number }

export class Game {
  tick = 0
  private players = new Map<number, Player>()
  private coins: Coin[] = []
  private nextCoinId = 1
  private readonly random: () => number

  constructor(random: () => number = Math.random) {
    this.random = random
    for (let i = 0; i < COIN_COUNT; i++) this.coins.push(this.newCoin())
  }

  /** Returns null when the arena is full. */
  join(name: string, bot = false): PlayerInfo | null {
    let id = 1
    while (this.players.has(id)) id++
    if (id > MAX_PLAYERS) return null
    const { x, y } = this.randomPlace(PLAYER_RADIUS)
    this.players.set(id, { id, name, bot, score: 0, x, y, dx: 0, dy: 0, lastInputSeq: 0 })
    return { id, name, bot, score: 0 }
  }

  leave(id: number) {
    this.players.delete(id)
  }

  /** Old inputs are ignored: datagrams can arrive in the wrong order. */
  applyInput(id: number, input: Input): boolean {
    const player = this.players.get(id)
    if (!player || input.seq <= player.lastInputSeq) return false
    player.lastInputSeq = input.seq
    player.dx = input.dx
    player.dy = input.dy
    return true
  }

  /** Moves the world forward by one tick and returns what must be told reliably. */
  step(): GameEvent[] {
    this.tick++
    const events: GameEvent[] = []
    for (const player of this.players.values()) {
      if (player.bot) this.steerBot(player)
      this.move(player)
      const event = this.collectCoin(player)
      if (event) events.push(event)
    }
    return events
  }

  snapshot(): Snapshot {
    return { tick: this.tick, positions: [...this.players.values()].map(({ id, x, y }) => ({ id, x, y })) }
  }

  playerList(): PlayerInfo[] {
    return [...this.players.values()].map(({ id, name, bot, score }) => ({ id, name, bot, score }))
  }

  coinList(): Coin[] {
    return [...this.coins]
  }

  private move(player: Player) {
    const length = Math.hypot(player.dx, player.dy) || 1 // diagonal must not be faster
    const step = (SPEED * TICK_MS) / 1000 / length
    player.x = clamp(player.x + player.dx * step, PLAYER_RADIUS, ARENA.width - PLAYER_RADIUS)
    player.y = clamp(player.y + player.dy * step, PLAYER_RADIUS, ARENA.height - PLAYER_RADIUS)
  }

  private collectCoin(player: Player): GameEvent | null {
    const index = this.coins.findIndex((c) => Math.hypot(c.x - player.x, c.y - player.y) < PLAYER_RADIUS + COIN_RADIUS)
    if (index === -1) return null
    const takenCoinId = this.coins[index]!.id
    const newCoin = this.newCoin()
    this.coins[index] = newCoin
    player.score++
    return { type: 'coin', playerId: player.id, score: player.score, takenCoinId, newCoin }
  }

  /** Each bot likes a different coin, so they do not all run in one group. */
  private steerBot(bot: Player) {
    const target = this.coins[bot.id % this.coins.length]!
    const angle = Math.atan2(target.y - bot.y, target.x - bot.x)
    bot.dx = Math.cos(angle)
    bot.dy = Math.sin(angle)
  }

  private newCoin(): Coin {
    return { id: this.nextCoinId++, ...this.randomPlace(COIN_RADIUS * 3) }
  }

  private randomPlace(margin: number) {
    return {
      x: margin + this.random() * (ARENA.width - 2 * margin),
      y: margin + this.random() * (ARENA.height - 2 * margin),
    }
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
