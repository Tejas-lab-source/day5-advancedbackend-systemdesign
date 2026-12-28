import { expect, test } from 'vitest'
import { parseNetwork } from '../server/httpServer.ts'
import { Game } from '../server/game.ts'
import { ARENA, HEARTBEAT, MAX_PLAYERS, PLAYER_RADIUS } from '../shared/protocol.ts'

const middle = () => 0.5 // every random place is the middle of the arena

test('the server decides the position from the input', () => {
  const game = new Game(middle)
  const { id } = game.join('A')!
  game.applyInput(id, { seq: 1, dx: 1, dy: 0 })
  game.step()
  expect(game.snapshot()).toEqual({ tick: 1, positions: [{ id, x: 513, y: 300 }] }) // 260 px/s for 50 ms
})

test('an old input is ignored', () => {
  const game = new Game(middle)
  const { id } = game.join('A')!
  expect(game.applyInput(id, { seq: 5, dx: 1, dy: 0 })).toBe(true)
  expect(game.applyInput(id, { seq: 4, dx: -1, dy: 0 })).toBe(false)
  game.step()
  expect(game.snapshot().positions[0]!.x).toBe(513)
})

test('a heartbeat never changes the direction', () => {
  const game = new Game(middle)
  const { id } = game.join('A')!
  expect(game.applyInput(id, HEARTBEAT)).toBe(false)
  game.applyInput(id, { seq: 1, dx: 1, dy: 0 })
  expect(game.applyInput(id, HEARTBEAT)).toBe(false)
  game.step()
  expect(game.snapshot().positions[0]!.x).toBe(513)
})

test('diagonal is not faster, and walls stop the player', () => {
  const game = new Game(middle)
  const { id } = game.join('A')!
  game.applyInput(id, { seq: 1, dx: 1, dy: 1 })
  game.step()
  const { x, y } = game.snapshot().positions[0]!
  expect(Math.hypot(x - 500, y - 300)).toBeCloseTo(13)
  for (let i = 0; i < 200; i++) game.step()
  expect(game.snapshot().positions[0]).toEqual({ id, x: ARENA.width - PLAYER_RADIUS, y: ARENA.height - PLAYER_RADIUS })
})

test('touching a coin gives one point and a new coin', () => {
  const game = new Game(middle)
  const { id } = game.join('A')!
  const coinsBefore = game.coinList().length
  const [event] = game.step()
  expect(event).toMatchObject({ type: 'coin', playerId: id, score: 1 })
  expect(game.playerList()[0]!.score).toBe(1)
  expect(game.coinList()).toHaveLength(coinsBefore)
})

test('bots collect coins without help, and the arena has a limit', () => {
  const game = new Game()
  for (let i = 0; i < MAX_PLAYERS; i++) expect(game.join('Bot', true)).not.toBeNull()
  expect(game.join('one too many')).toBeNull()
  for (let i = 0; i < 400; i++) game.step()
  expect(game.playerList().reduce((sum, p) => sum + p.score, 0)).toBeGreaterThan(5)
})

test('the slider API refuses wrong values', () => {
  expect(parseNetwork('{"lossPercent":30,"delayMs":60}')).toEqual({ lossPercent: 30, delayMs: 60 })
  for (const bad of ['', '{}', 'null', '{"lossPercent":99,"delayMs":0}', '{"lossPercent":"30","delayMs":0}']) {
    expect(parseNetwork(bad)).toBeNull()
  }
})
