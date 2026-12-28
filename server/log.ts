type Tag = 'START' | 'CERT' | 'WEBTRANSPORT' | 'GAME' | 'SIMULATED-LOSS' | 'FREEZE' | 'STATS' | 'ERROR'

export function log(tag: Tag, message: string) {
  if (process.env.QUIET || process.env.VITEST) return
  const time = new Date().toISOString().slice(11, 23)
  console.log(`${time} [${tag}] ${message}`)
}
