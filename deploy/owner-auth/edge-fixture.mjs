// Isolated contract fixture only. Never run as an application upstream.
import { createServer } from 'node:http'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'

const { secret, ownerId } = JSON.parse(readFileSync('/fixture/config.json', 'utf8'))
function check(bearer) {
  try {
    const [head, payload, signature] = bearer?.match(/^Bearer (.+)$/)?.[1].split('.') ?? []
    const expected = createHmac('sha256', secret).update(`${head}.${payload}`).digest()
    const body = JSON.parse(Buffer.from(payload, 'base64url'))
    return timingSafeEqual(expected, Buffer.from(signature, 'base64url')) && body.id === ownerId && body.exp > Date.now() / 1000
  }
  catch { return false }
}
for (const port of [3000, 3002, 3010]) {
  createServer((req, res) => {
    if (req.url === '/health') return res.end('OK')
    const base = !req.headers.cookie && !req.headers['x-api-key'] && !req.headers['x-aitoearn-backend-authorization']
    const body = port === 3000
      ? { verified: req.headers['x-aitoearn-owner-session'] === '1', credentialHeadersAbsent: base && !req.headers.authorization }
      : { route: req.url, authorized: check(req.headers.authorization), credentialHeadersAbsent: base && !req.headers['x-aitoearn-owner-session'] }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }).listen(port, '0.0.0.0')
}
