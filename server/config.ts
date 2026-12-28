import { existsSync } from 'node:fs'

// Node reads .env files itself, so we do not need a library for it.
if (existsSync('.env')) process.loadEnvFile('.env')

function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a positive number`)
  return value
}

// Everything listens on 127.0.0.1: this is a local demo, not a public server.
export const HOST = '127.0.0.1'

export const config = {
  httpPort: numberFromEnv('HTTP_PORT', 8080),
  relayPort: numberFromEnv('RELAY_PORT', 4433),
  webTransportPort: numberFromEnv('WEBTRANSPORT_PORT', 4434),
  network: {
    lossPercent: numberFromEnv('SIMULATED_LOSS_PERCENT', 0),
    delayMs: numberFromEnv('SIMULATED_DELAY_MS', 60),
  },
}
