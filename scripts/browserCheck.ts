// npm run test:browser
// Opens the real page in real Chromium and checks the failure demo, using only the UI.
// Needs a build ("npx vite build") and, once, "npx playwright install chromium".
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'

const PORT = '8090'
const server = spawn(process.execPath, ['server/index.ts'], {
  env: { ...process.env, HTTP_PORT: PORT, RELAY_PORT: '4453', WEBTRANSPORT_PORT: '4454', SIMULATED_LOSS_PERCENT: '0', SIMULATED_DELAY_MS: '60' },
  stdio: 'inherit',
})
const browser = await chromium.launch()
let failed = false

try {
  await waitForHealth()
  const page = await browser.newPage({ viewport: { width: 1920, height: 950 } })
  page.on('pageerror', (error) => check(`no page error (${error.message})`, false))
  await page.goto(`http://localhost:${PORT}`)
  await page.getByRole('button', { name: 'Play' }).click()
  await page.getByRole('button', { name: 'Add 3 bots' }).click()
  await page.keyboard.down('KeyD')
  await sleep(6000)
  const healthy = await readBoth(page)
  console.log('healthy network', healthy)
  check('no visible freeze without loss', healthy.datagram.longest < 100 && healthy.stream.longest < 100)
  check('no lost positions without loss', healthy.datagram.lost === 0)
  await screenshot(page, 'healthy')

  await page.getByRole('button', { name: /Break the network/ }).click()
  await sleep(10_000)
  const broken = await readBoth(page)
  console.log('30% simulated loss', broken)
  check('datagram lane lost some positions', broken.datagram.lost > 10)
  check('ordered stream froze for a visible time', broken.stream.longest > 250)
  check('ordered stream was frozen much more', broken.stream.share > broken.datagram.share * 3)
  check('picture check: ordered stream stands still while datagrams move', await seeFreezeInPixels(page))
  await screenshot(page, 'broken')
  await page.getByRole('button', { name: 'Light / dark' }).click()
  await screenshot(page, 'broken-dark')

  await page.getByRole('button', { name: /Heal it/ }).click()
  await sleep(12_000)
  const healed = await readBoth(page)
  console.log('healed network', healed)
  check('both lanes recover', healed.stream.longest < 100 && healed.datagram.longest < 100)
  check('both lanes show the same coins at the end', Math.abs(healed.stream.coins - healed.datagram.coins) <= 1)
} finally {
  await browser.close()
  server.kill()
}
process.exit(failed ? 1 : 0)

async function readBoth(page: Page) {
  const read = async (lane: string, stat: string) =>
    Number((await page.locator(`[data-lane="${lane}"] [data-stat="${stat}"] dd`).innerText()).replace(/[^\d]/g, ''))
  const readLane = async (lane: string) => ({
    longest: await read(lane, 'longest'),
    share: await read(lane, 'share'),
    lost: await read(lane, 'lost'),
    coins: await read(lane, 'coins'),
  })
  return { datagram: await readLane('datagram'), stream: await readLane('ordered-stream') }
}

/** Do not trust our own numbers only: compare the pixels of both arenas 150 ms apart during a freeze. */
async function seeFreezeInPixels(page: Page): Promise<boolean> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.locator('[data-lane="ordered-stream"][data-frozen="true"]').waitFor({ timeout: 10_000 })
    const [streamStill, datagramMoved] = await page.evaluate(async () => {
      const picture = (lane: string) => document.querySelector<HTMLCanvasElement>(`[data-lane="${lane}"] canvas`)!.toDataURL()
      const before = [picture('ordered-stream'), picture('datagram')]
      await new Promise((resolve) => setTimeout(resolve, 150))
      return [picture('ordered-stream') === before[0], picture('datagram') !== before[1]]
    })
    if (streamStill && datagramMoved) return true
  }
  return false
}

async function screenshot(page: Page, name: string) {
  if (!process.env.SCREENSHOTS) return
  mkdirSync(process.env.SCREENSHOTS, { recursive: true })
  await page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}.png` })
}

async function waitForHealth() {
  for (let i = 0; i < 50; i++) {
    const ok = await fetch(`http://localhost:${PORT}/health`).then((r) => r.ok, () => false)
    if (ok) return
    await sleep(100)
  }
  throw new Error('Server did not start')
}

function check(what: string, ok: boolean) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`)
  if (!ok) failed = true
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
