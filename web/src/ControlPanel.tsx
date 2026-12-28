import type { Lane, SimulatedNetwork } from '../../shared/protocol.ts'
import type { LaneClient } from './laneClient.ts'

type Props = {
  client: LaneClient
  network: SimulatedNetwork
  onNetwork: (network: SimulatedNetwork) => void
  inputLane: Lane
  onInputLane: (lane: Lane) => void
}

export function ControlPanel({ client, network, onNetwork, inputLane, onInputLane }: Props) {
  const { lossPercent, delayMs } = network
  const players = [...client.players.values()].sort((a, b) => b.score - a.score)
  const bad = lossPercent > 0

  return (
    <section className="controls">
      <div className="control loss" data-bad={bad}>
        <label htmlFor="loss">
          Simulated packet loss <b>{lossPercent}%</b>
        </label>
        <Slider id="loss" max={50} step={5} value={lossPercent} onChange={(v) => onNetwork({ delayMs, lossPercent: v })} />
        <div className="buttons">
          <button className="danger" onClick={() => onNetwork({ delayMs, lossPercent: 30 })}>Break the network (30%)</button>
          <button onClick={() => onNetwork({ delayMs, lossPercent: 0 })}>Heal it (0%)</button>
        </div>
      </div>

      <div className="control">
        <label htmlFor="delay">
          Simulated delay, each way <b>{delayMs} ms</b>
        </label>
        <Slider id="delay" max={150} step={10} value={delayMs} onChange={(v) => onNetwork({ lossPercent, delayMs: v })} />
        <fieldset>
          <legend>My keys (WASD or arrows) travel by</legend>
          <label>
            <input type="radio" name="lane" checked={inputLane === 'datagram'} onChange={() => onInputLane('datagram')} /> Datagrams
          </label>
          <label>
            <input type="radio" name="lane" checked={inputLane === 'ordered-stream'} onChange={() => onInputLane('ordered-stream')} /> Ordered stream
          </label>
        </fieldset>
      </div>

      <div className="control">
        <span className="label">Scores <small>(reliable stream)</small></span>
        <ol className="scores">
          {players.map((p) => (
            <li key={p.id}>
              <i style={{ background: `var(--player-${p.id})` }} />
              {p.name} <b>{p.score}</b>
            </li>
          ))}
        </ol>
        <div className="buttons">
          <button onClick={() => [1, 2, 3].forEach(() => client.send({ type: 'add-bot' }))}>Add 3 bots</button>
          <button onClick={() => client.send({ type: 'remove-bots' })}>Remove bots</button>
        </div>
      </div>
    </section>
  )
}

type SliderProps = { id: string; max: number; step: number; value: number; onChange: (value: number) => void }

function Slider(props: SliderProps) {
  return (
    <input
      type="range"
      id={props.id}
      min={0}
      max={props.max}
      step={props.step}
      value={props.value}
      onChange={(e) => props.onChange(Number(e.target.value))}
      // Give the arrow keys back to the game after using the mouse.
      onPointerUp={(e) => e.currentTarget.blur()}
    />
  )
}
