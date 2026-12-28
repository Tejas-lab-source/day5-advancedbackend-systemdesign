import { useEffect, useRef } from 'react'
import { FREEZE_WINDOW_MS } from '../../shared/freezeMeter.ts'
import { drawArena } from './drawArena.ts'
import type { LaneClient } from './laneClient.ts'

const TEXT = {
  datagram: {
    title: 'Datagrams',
    subtitle: 'positions can be lost, the next one replaces them',
    lost: 'never sent again',
  },
  'ordered-stream': {
    title: 'One ordered stream',
    subtitle: 'everything waits in line, like TCP or WebSocket',
    lost: 'QUIC sends them again, late',
  },
}
const VISIBLE_FREEZE_MS = 100 // shorter stops are hard to see

export function LaneView({ client }: { client: LaneClient }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      drawArena(canvas.current!, client, client.nextFrame(performance.now()).positions)
      frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [client])

  const text = TEXT[client.lane]
  const { meter, buffer } = client
  const frozenNow = meter.currentMs()
  const isFrozen = frozenNow >= VISIBLE_FREEZE_MS
  const freezes = meter.recentFreezes()
  const frozenRecently = freezes.reduce((sum, f) => sum + f.to - f.from, 0)
  const coins = [...client.players.values()].reduce((sum, p) => sum + p.score, 0)

  return (
    <section className="lane" data-lane={client.lane} data-frozen={isFrozen}>
      <header>
        <div>
          <h2>{text.title}</h2>
          <p>{text.subtitle}</p>
        </div>
        <Badge client={client} frozenMs={isFrozen ? frozenNow : 0} />
      </header>
      <canvas ref={canvas} />
      <Timeline client={client} />
      <dl>
        <Stat label="Longest freeze, last 10 s" value={`${Math.round(meter.longestRecentMs())} ms`} id="longest" />
        <Stat label="Time frozen, last 10 s" value={`${Math.min(100, Math.round((frozenRecently / FREEZE_WINDOW_MS) * 100))}%`} id="share" />
        <Stat label={`Positions lost (${text.lost})`} value={buffer.missing.toLocaleString('en')} id="lost" />
        <Stat label="Coins counted (reliable)" value={coins.toLocaleString('en')} id="coins" />
      </dl>
    </section>
  )
}

function Badge({ client, frozenMs }: { client: LaneClient; frozenMs: number }) {
  if (client.status === 'connecting') return <span className="badge">Connecting…</span>
  if (client.status !== 'open') return <span className="badge bad">✕ Disconnected</span>
  if (frozenMs > 0) return <span className="badge bad">■ FROZEN {Math.round(frozenMs / 10) * 10} ms</span>
  return <span className="badge good">▶ Moving</span>
}

/** The last 10 seconds. Red blocks are the moments when the picture stood still. */
function Timeline({ client }: { client: LaneClient }) {
  const now = performance.now()
  const percent = (ms: number) => (ms / FREEZE_WINDOW_MS) * 100
  return (
    <div className="timeline">
      <span>10 s ago</span>
      <div className="track">
        {client.meter.recentFreezes().map((f) => {
          const start = Math.max(0, FREEZE_WINDOW_MS - (now - f.from))
          const end = FREEZE_WINDOW_MS - (now - f.to)
          return (
            <i
              key={f.from}
              title={`Frozen for ${Math.round(f.to - f.from)} ms`}
              style={{ left: `${percent(start)}%`, width: `${Math.max(0.2, percent(end - start))}%` }}
            />
          )
        })}
      </div>
      <span>now (red = frozen)</span>
    </div>
  )
}

function Stat({ label, value, id }: { label: string; value: string; id: string }) {
  return (
    <div data-stat={id}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
