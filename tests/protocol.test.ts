import { expect, test } from 'vitest'
import {
  decodeInput, decodeJson, decodeSnapshot, encodeFrame, encodeInput, encodeJsonFrame, encodeSnapshot,
  FrameKind, FrameReader,
} from '../shared/protocol.ts'

test('a snapshot survives encode and decode', () => {
  const snapshot = { tick: 123456, positions: [{ id: 1, x: 20, y: 580.5 }, { id: 8, x: 980, y: 20.25 }] }
  expect(decodeSnapshot(encodeSnapshot(snapshot))).toEqual(snapshot)
})

test('8 players fit easily in one datagram', () => {
  const positions = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, x: 500, y: 300 }))
  expect(encodeSnapshot({ tick: 1, positions }).length).toBe(45)
})

test('an input survives, and a cheating big speed is cut to 1', () => {
  expect(decodeInput(encodeInput({ seq: 7, dx: -1, dy: 1 }))).toEqual({ seq: 7, dx: -1, dy: 1 })
  expect(decodeInput(encodeInput({ seq: 8, dx: 100, dy: 0 }))).toEqual({ seq: 8, dx: 1, dy: 0 })
})

test('FrameReader finds messages in any chunk size', () => {
  const position = encodeSnapshot({ tick: 5, positions: [] })
  const bytes = new Uint8Array([
    ...encodeJsonFrame({ type: 'left', playerId: 3 }),
    ...encodeFrame(FrameKind.position, position),
  ])
  for (const chunkSize of [1, 4, bytes.length]) {
    const reader = new FrameReader()
    const frames = []
    for (let i = 0; i < bytes.length; i += chunkSize) frames.push(...reader.push(bytes.slice(i, i + chunkSize)))
    expect(frames.map((f) => f.kind)).toEqual([FrameKind.json, FrameKind.position])
    expect(decodeJson(frames[0]!.payload)).toEqual({ type: 'left', playerId: 3 })
    expect(frames[1]!.payload).toEqual(position)
  }
})
