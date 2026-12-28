import { useEffect } from 'react'
import { TICK_MS, type Lane } from '../../shared/protocol.ts'
import type { LaneClient } from './laneClient.ts'

const DIRECTIONS: Record<string, [dx: number, dy: number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
}

/** Sends the held direction 20 times per second, even when it did not change. That repairs lost inputs. */
export function useMovementKeys(clients: LaneClient[] | null, inputLane: Lane) {
  useEffect(() => {
    const client = clients?.find((c) => c.lane === inputLane)
    if (!client) return
    const held = new Set<string>()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement && event.code.startsWith('Arrow')) return // moves a slider
      if (!(event.code in DIRECTIONS)) return
      held.add(event.code)
      event.preventDefault() // no page scrolling
    }
    const onKeyUp = (event: KeyboardEvent) => held.delete(event.code)
    const releaseAll = () => held.clear()

    const timer = setInterval(() => {
      const directions = [...held].map((code) => DIRECTIONS[code]!)
      const dx = Math.sign(directions.reduce((sum, d) => sum + d[0], 0))
      const dy = Math.sign(directions.reduce((sum, d) => sum + d[1], 0))
      client.sendInput({ seq: nextSeq(), dx, dy })
    }, TICK_MS)

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseAll)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseAll)
    }
  }, [clients, inputLane])
}

// One counter for both lanes, so the server can always tell which input is the newest.
let seq = 0
function nextSeq() {
  return ++seq
}
