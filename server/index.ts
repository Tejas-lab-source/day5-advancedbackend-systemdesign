import { loadCertificate } from './certificate.ts'
import { config, HOST } from './config.ts'
import { GameServer } from './gameServer.ts'
import { createHttpServer } from './httpServer.ts'
import { log } from './log.ts'

const certificate = await loadCertificate()
const gameServer = new GameServer(certificate, config.webTransportPort, config.network)
await gameServer.start(config.relayPort)

createHttpServer(gameServer, certificate, config.relayPort).listen(config.httpPort, HOST, () => {
  log('WEBTRANSPORT', `HTTP/3 server on UDP ${config.webTransportPort}, lossy relay on UDP ${config.relayPort}`)
  log('START', `open http://localhost:${config.httpPort} in Google Chrome`)
})

// Every 5 seconds, tell how many packets the simulated bad network really dropped.
let lastDropped = 0
let lastForwarded = 0
setInterval(() => {
  const { dropped, forwarded, network } = gameServer.relay
  const newDropped = dropped - lastDropped
  const total = newDropped + forwarded - lastForwarded
  lastDropped = dropped
  lastForwarded = forwarded
  if (total === 0 || network.lossPercent === 0) return
  log('STATS', `last 5 s: relay dropped ${newDropped} of ${total} UDP packets (simulated loss ${network.lossPercent}%)`)
}, 5000)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    gameServer.stop()
    process.exit(0)
  })
}
