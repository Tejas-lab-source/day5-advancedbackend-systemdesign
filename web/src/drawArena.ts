import { ARENA, COIN_RADIUS, PLAYER_RADIUS, type Position } from '../../shared/protocol.ts'
import type { LaneClient } from './laneClient.ts'

const GRID = 100

export function drawArena(canvas: HTMLCanvasElement, client: LaneClient, positions: Position[]) {
  // Draw at the real screen resolution, so the recording is sharp.
  const width = Math.round(canvas.clientWidth * devicePixelRatio)
  const height = Math.round(canvas.clientHeight * devicePixelRatio)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const style = getComputedStyle(canvas)
  const color = (name: string) => style.getPropertyValue(name)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(width / ARENA.width, 0, 0, height / ARENA.height, 0, 0)
  ctx.clearRect(0, 0, ARENA.width, ARENA.height)

  ctx.strokeStyle = color('--grid')
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = GRID; x < ARENA.width; x += GRID) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, ARENA.height)
  }
  for (let y = GRID; y < ARENA.height; y += GRID) {
    ctx.moveTo(0, y)
    ctx.lineTo(ARENA.width, y)
  }
  ctx.stroke()

  for (const coin of client.coins.values()) {
    circle(ctx, coin.x, coin.y, COIN_RADIUS, color('--coin'))
    ctx.strokeStyle = color('--coin-edge')
    ctx.lineWidth = 3
    ctx.stroke()
  }

  ctx.textAlign = 'center'
  for (const { id, x, y } of positions) {
    const player = client.players.get(id)
    circle(ctx, x, y, PLAYER_RADIUS, color(`--player-${id}`))
    if (id === client.playerId) {
      ctx.strokeStyle = color('--text')
      ctx.lineWidth = 4
      ctx.stroke()
    }
    if (!player) continue // the reliable "joined" message is still on its way
    ctx.fillStyle = color('--text')
    ctx.font = '600 20px system-ui, sans-serif'
    const labelY = y < 60 ? y + PLAYER_RADIUS + 22 : y - PLAYER_RADIUS - 9
    ctx.fillText(`${player.name}  ${player.score}`, Math.min(ARENA.width - 60, Math.max(60, x)), labelY)
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, fill: string) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
}
