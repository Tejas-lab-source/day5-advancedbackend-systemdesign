import { useEffect, useState, type FormEvent } from 'react'
import { TICK_RATE, type Lane, type SimulatedNetwork } from '../../shared/protocol.ts'
import { ServerClock } from '../../shared/snapshotBuffer.ts'
import { ControlPanel } from './ControlPanel.tsx'
import { LaneClient, type ConnectionInfo } from './laneClient.ts'
import { LaneView } from './LaneView.tsx'
import { useMovementKeys } from './useMovementKeys.ts'

const SCREEN_REFRESH_MS = 100

export function App() {
  const [clients, setClients] = useState<LaneClient[] | null>(null)
  const [inputLane, setInputLane] = useState<Lane>('datagram')
  const [error, setError] = useState('')
  useMovementKeys(clients, inputLane)
  useRefresh(clients !== null)

  if (!('WebTransport' in window)) {
    return <Message title="This browser has no WebTransport">Please open this page in a current Google Chrome. There is no WebSocket fallback, on purpose.</Message>
  }

  async function play(name: string) {
    try {
      const response = await fetch('/api/connection')
      if (!response.ok) throw new Error('the game server is not running')
      const info = (await response.json()) as ConnectionInfo
      const clock = new ServerClock()
      const token = crypto.randomUUID() // tells the server that both connections are the same person
      const lanes = [new LaneClient(info, 'datagram', clock), new LaneClient(info, 'ordered-stream', clock)]
      await Promise.all(lanes.map((lane) => lane.join(token, name)))
      setError('')
      setClients(lanes)
    } catch (cause) {
      setError(`Could not open the WebTransport connection: ${cause instanceof Error ? cause.message : cause}`)
    }
  }

  if (!clients) return <JoinForm onPlay={play} error={error} />
  if (clients.some((c) => c.status === 'full')) return <Message title="The arena is full">8 people are already playing.</Message>
  if (clients.some((c) => c.status === 'closed')) {
    return <Message title="Connection closed">The server stopped, or the network was down for too long.</Message>
  }

  const [main] = clients
  const network = main!.network
  return (
    <main>
      <header className="top">
        <h1>WebTransport <span>Multiplayer Game State</span></h1>
        <p>HTTP/3 over QUIC · {TICK_RATE} ticks per second · same game, two ways to send positions</p>
        {network && network.lossPercent > 0 && <strong className="badge bad">SIMULATED LOSS {network.lossPercent}%</strong>}
        <ThemeButton />
      </header>
      <div className="lanes">
        {clients.map((client) => <LaneView key={client.lane} client={client} />)}
      </div>
      {network && (
        <ControlPanel client={main!} network={network} onNetwork={setNetwork} inputLane={inputLane} onInputLane={setInputLane} />
      )}
    </main>
  )

  async function setNetwork(next: SimulatedNetwork) {
    // Normal HTTP: the slider must keep working when the game network is bad.
    main!.network = next
    await fetch('/api/simulated-network', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(next),
    }).catch(() => setError('Could not reach the server'))
  }
}

/** The game state lives outside React, because it changes 20 times per second. We redraw the numbers 10 times per second. */
function useRefresh(active: boolean) {
  const [, setCount] = useState(0)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setCount((n) => n + 1), SCREEN_REFRESH_MS)
    return () => clearInterval(timer)
  }, [active])
}

function JoinForm({ onPlay, error }: { onPlay: (name: string) => Promise<void>; error: string }) {
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    await onPlay(String(new FormData(event.currentTarget).get('name')))
    setBusy(false)
  }
  return (
    <form className="card" onSubmit={submit}>
      <h1>WebTransport <span>Multiplayer Game State</span></h1>
      <p>Move with WASD or the arrow keys. Collect coins.</p>
      <input name="name" defaultValue="Tejas" maxLength={16} aria-label="Your name" />
      <button className="primary" disabled={busy}>{busy ? 'Connecting…' : 'Play'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

function Message({ title, children }: { title: string; children: string }) {
  return (
    <div className="card">
      <h1>{title}</h1>
      <p>{children}</p>
      <button className="primary" onClick={() => location.reload()}>Reload</button>
    </div>
  )
}

function ThemeButton() {
  function toggle() {
    const root = document.documentElement
    const isDark = getComputedStyle(root).colorScheme === 'dark'
    root.dataset.theme = isDark ? 'light' : 'dark'
  }
  return <button onClick={toggle}>Light / dark</button>
}
