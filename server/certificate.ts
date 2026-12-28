// WebTransport always needs TLS. For localhost we make our own certificate and give its hash
// to the browser (serverCertificateHashes). Browsers only allow this when the certificate
// uses an ECDSA key and is valid for 14 days or less.
import { createHash, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { generate } from 'selfsigned'
import { log } from './log.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const VALID_DAYS = 13 // one day below the browser limit
const CERT_FILE = 'certs/cert.pem'
const KEY_FILE = 'certs/key.pem'

export type Certificate = { cert: string; key: string; hash: string; validTo: Date }

function describe(cert: string, key: string): Certificate {
  const x509 = new X509Certificate(cert)
  return {
    cert,
    key,
    // The browser compares the SHA-256 of the whole certificate in DER (binary) form.
    hash: createHash('sha256').update(x509.raw).digest('base64'),
    validTo: new Date(x509.validTo),
  }
}

export async function createCertificate(): Promise<Certificate> {
  const notBeforeDate = new Date(Date.now() - 60 * 60 * 1000) // one hour back, for clocks that are a bit off
  const pems = await generate([{ name: 'commonName', value: 'localhost' }], {
    keyType: 'ec',
    curve: 'P-256',
    algorithm: 'sha256',
    notBeforeDate,
    notAfterDate: new Date(notBeforeDate.getTime() + VALID_DAYS * DAY_MS),
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] }],
  })
  return describe(pems.cert, pems.private)
}

/** Uses the saved certificate, or makes a new one if it is missing or ends within a day. */
export async function loadCertificate(force = false): Promise<Certificate> {
  if (!force && existsSync(CERT_FILE) && existsSync(KEY_FILE)) {
    const saved = describe(readFileSync(CERT_FILE, 'utf8'), readFileSync(KEY_FILE, 'utf8'))
    if (saved.validTo.getTime() - Date.now() > DAY_MS) return saved
  }
  const created = await createCertificate()
  mkdirSync('certs', { recursive: true })
  writeFileSync(CERT_FILE, created.cert)
  writeFileSync(KEY_FILE, created.key, { mode: 0o600 })
  log('CERT', `new ECDSA P-256 certificate, valid until ${created.validTo.toISOString()}`)
  return created
}

// "npm run cert" runs this file directly.
if (import.meta.main) await loadCertificate(process.argv.includes('--force'))
