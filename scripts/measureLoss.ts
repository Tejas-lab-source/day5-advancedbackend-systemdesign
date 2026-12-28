// npm run demo:loss
// Plays the same game on both lanes at several levels of simulated loss and prints what was measured.
// The levels run side by side, each with its own server, so the whole run takes about 20 seconds.
import { parseArgs } from 'node:util'
import { createCertificate } from '../server/certificate.ts'
import { GameServer } from '../server/gameServer.ts'
import { FreezeMeter } from '../shared/freezeMeter.ts'
import { LaneProbe } from './laneProbe.ts'

const { values } = parseArgs({
  options: { seconds: { type: 'string', default: '15' }, delay: { type: 'string', default: '60' } },
})
const seconds = Number(values.seconds)
const delayMs = Number(values.delay)
const certificate = await createCertificate()

console.log(`SIMULATED network: ${delayMs} ms delay each way, ${seconds} s per loss level. Measuring...`)
process.env.QUIET = '1' // hide the server log, we only want the table
const results = await Promise.all([0, 10, 20, 30].map(measure))
console.table(results.flat())
process.exit(0)

async function measure(lossPercent: number, index: number) {
  // Other ports than "npm start", so both can run at the same time.
  const server = new GameServer(certificate, 5500 + index, { lossPercent: 0, delayMs })
  const port = await server.start(5600 + index)
  const url = `https://127.0.0.1:${port}/game`
  const probes = await Promise.all([
    LaneProbe.open(url, certificate.hash, 'datagram', 'probe'),
    LaneProbe.open(url, certificate.hash, 'ordered-stream', 'probe'),
  ])
  for (let i = 0; i < 4; i++) probes[0]!.send({ type: 'add-bot' })
  await sleep(1500) // connect and warm up without loss
  for (const probe of probes) probe.meter = new FreezeMeter()
  server.setNetwork({ lossPercent, delayMs })
  await sleep(seconds * 1000)
  return probes.map((probe) => ({ 'simulated loss': `${lossPercent}%`, ...probe.summary() }))
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
