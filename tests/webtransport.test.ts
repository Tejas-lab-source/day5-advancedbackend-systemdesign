// These tests use real QUIC connections on localhost, with the lossy relay in the middle.
import { X509Certificate } from 'node:crypto'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { LaneProbe } from '../scripts/laneProbe.ts'
import { createCertificate, type Certificate } from '../server/certificate.ts'
import { GameServer } from '../server/gameServer.ts'
import { FreezeMeter } from '../shared/freezeMeter.ts'

let certificate: Certificate
let server: GameServer
let url: string

beforeAll(async () => {
  certificate = await createCertificate()
  server = new GameServer(certificate, 5534, { lossPercent: 0, delayMs: 60 })
  url = `https://127.0.0.1:${await server.start(0)}/game`
})
afterAll(() => server.stop())

test('the certificate follows the browser rules: ECDSA and 14 days or less', () => {
  const x509 = new X509Certificate(certificate.cert)
  const days = (Date.parse(x509.validTo) - Date.parse(x509.validFrom)) / 86_400_000
  expect(x509.publicKey.asymmetricKeyType).toBe('ec')
  expect(days).toBeLessThanOrEqual(14)
})

test('an input sent as a datagram moves the player', async () => {
  const probe = await LaneProbe.open(url, certificate.hash, 'datagram', 'mover')
  await waitUntil(() => probe.buffer.received > 0)
  const xNow = () => server.game.snapshot().positions[0]!.x
  const direction = xNow() > 500 ? -1 : 1 // walk away from the near wall
  const before = xNow()
  probe.sendInput({ seq: 1, dx: direction, dy: 0 })
  await waitUntil(() => Math.abs(xNow() - before) > 50)
  probe.close()
  await waitUntil(() => server.connectionCount === 0)
  expect(server.game.playerList()).toEqual([]) // the player leaves with the connection
})

test('FAILURE CASE: with 30% simulated loss the ordered stream freezes, datagrams stay playable, scores survive', async () => {
  const datagram = await LaneProbe.open(url, certificate.hash, 'datagram', 'same-person')
  const stream = await LaneProbe.open(url, certificate.hash, 'ordered-stream', 'same-person')
  const lanes = [datagram, stream]
  for (let i = 0; i < 4; i++) datagram.send({ type: 'add-bot' })
  await sleep(1500)
  for (const lane of lanes) lane.meter = new FreezeMeter()

  server.setNetwork({ lossPercent: 30, delayMs: 60 })
  await sleep(15_000)
  const result = { datagram: datagram.summary(), stream: stream.summary() }
  console.log('measured with 30% SIMULATED loss', result)

  // A dead connection would look like a very long freeze, so check this first.
  expect(lanes.map((lane) => lane.isClosed)).toEqual([false, false])
  // Datagrams: positions are really lost, but the picture keeps moving.
  expect(result.datagram.snapshotsMissing).toBeGreaterThan(20)
  // Ordered stream: nothing is lost, but one missing packet blocks everything behind it.
  expect(result.stream.snapshotsMissing).toBe(0)
  expect(result.stream.longestFreezeMs).toBeGreaterThan(250)
  expect(result.stream.frozenPercent).toBeGreaterThan(result.datagram.frozenPercent * 3)

  // Heal the network. Every coin message must have arrived in both lanes.
  server.setNetwork({ lossPercent: 0, delayMs: 60 })
  datagram.send({ type: 'remove-bots' })
  await waitUntil(() => lanes.every((l) => l.events.filter((e) => e.type === 'left').length === 4))
  const coins = (lane: LaneProbe) => lane.events.filter((e) => e.type === 'coin').map((e) => e.takenCoinId)
  const [some, all] = [coins(datagram), coins(stream)].sort((a, b) => a.length - b.length)
  expect(some!.length).toBeGreaterThan(5)
  expect(all!.slice(-some!.length)).toEqual(some) // one lane joined a moment earlier
  for (const lane of lanes) lane.close()
})

async function waitUntil(condition: () => boolean, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${condition}`)
    await sleep(20)
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
