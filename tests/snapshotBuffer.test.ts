import { expect, test } from 'vitest'
import { FreezeMeter } from '../shared/freezeMeter.ts'
import { ServerClock, SnapshotBuffer } from '../shared/snapshotBuffer.ts'

const at = (tick: number, x: number) => ({ tick, positions: [{ id: 1, x, y: 0 }] })

test('old and repeated snapshots are ignored', () => {
  const buffer = new SnapshotBuffer()
  expect(buffer.add(at(10, 100))).toBe(true)
  expect(buffer.add(at(12, 120))).toBe(true)
  expect(buffer.add(at(11, 110))).toBe(false) // arrived late
  expect(buffer.add(at(12, 999))).toBe(false) // arrived twice
  expect(buffer.newestTick).toBe(12)
  expect(buffer.ignoredOld).toBe(2)
  expect(buffer.missing).toBe(1) // tick 11 was never used
})

test('interpolation draws between two snapshots, also over a lost one', () => {
  const buffer = new SnapshotBuffer()
  buffer.add(at(10, 100)) // 500 ms
  buffer.add(at(12, 120)) // 600 ms, tick 11 was lost
  expect(buffer.sample(525).positions[0]!.x).toBe(105)
  expect(buffer.sample(550)).toEqual({ positions: [{ id: 1, x: 110, y: 0 }], frozen: false })
})

test('without newer snapshots the picture stands still', () => {
  const buffer = new SnapshotBuffer()
  buffer.add(at(10, 100))
  expect(buffer.sample(700)).toEqual({ positions: [{ id: 1, x: 100, y: 0 }], frozen: true })
})

test('the server clock trusts the fastest packet', () => {
  const clock = new ServerClock()
  expect(clock.serverTime(0)).toBeNull()
  clock.observe(10, 540) // 40 ms on the way
  clock.observe(11, 800) // 250 ms on the way
  expect(clock.serverTime(800)).toBe(760)
})

test('the freeze meter measures freezes and forgets them after 10 seconds', () => {
  const meter = new FreezeMeter()
  meter.update(0, false)
  for (let now = 100; now <= 500; now += 100) expect(meter.update(now, true)).toBeNull()
  expect(meter.currentMs()).toBe(500)
  expect(meter.update(600, false)).toBe(500) // reported when it ends
  expect(meter.longestRecentMs()).toBe(500)
  for (let now = 700; now <= 11_000; now += 100) meter.update(now, false)
  expect(meter.longestRecentMs()).toBe(0)
  expect(meter.longestMs).toBe(500)
})

test('a hidden browser tab is not a freeze', () => {
  const meter = new FreezeMeter()
  meter.update(0, false)
  meter.update(30_000, true)
  expect(meter.currentMs()).toBe(0)
})
