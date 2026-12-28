// Plain HTTP for the page, the health check and the loss slider.
// The slider uses HTTP on purpose: this path does not go through the lossy relay,
// so you can always turn the loss down again.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { SimulatedNetwork } from '../shared/protocol.ts'
import type { Certificate } from './certificate.ts'
import type { GameServer } from './gameServer.ts'

const DIST = join(import.meta.dirname, '..', 'dist')
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
}
const MAX_LOSS_PERCENT = 50
const MAX_DELAY_MS = 150

export function createHttpServer(gameServer: GameServer, certificate: Certificate, relayPort: number) {
  return createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    if (pathname === '/health') {
      return sendJson(response, 200, {
        status: 'ok',
        tick: gameServer.game.tick,
        connections: gameServer.connectionCount,
        certificateValidTo: certificate.validTo,
      })
    }
    if (pathname === '/api/connection') {
      return sendJson(response, 200, { url: `https://127.0.0.1:${relayPort}/game`, certificateHash: certificate.hash })
    }
    if (pathname === '/api/simulated-network' && request.method === 'POST') {
      const network = parseNetwork(await readBody(request))
      if (!network) return sendJson(response, 400, { error: `loss 0-${MAX_LOSS_PERCENT} %, delay 0-${MAX_DELAY_MS} ms` })
      gameServer.setNetwork(network)
      return sendJson(response, 200, network)
    }
    sendFile(response, pathname)
  })
}

export function parseNetwork(body: string): SimulatedNetwork | null {
  try {
    const { lossPercent, delayMs } = JSON.parse(body)
    const valid = isBetween(lossPercent, 0, MAX_LOSS_PERCENT) && isBetween(delayMs, 0, MAX_DELAY_MS)
    return valid ? { lossPercent, delayMs } : null
  } catch {
    return null
  }
}

function isBetween(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && value >= min && value <= max
}

async function readBody(request: IncomingMessage): Promise<string> {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > 1000) break
  }
  return body
}

function sendJson(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
}

function sendFile(response: ServerResponse, pathname: string) {
  const file = join(DIST, normalize(pathname === '/' ? '/index.html' : pathname))
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
    return sendJson(response, 404, { error: 'not found' })
  }
  response.writeHead(200, { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
}
