// Run only on an isolated edge with an empty owner database, fixture upstreams,
// and a fixture-only pairing approval function. No production logins or writes.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

export async function verifyEdge({ base, origin, approve }) {
  const request = (path, { cookie, form, method, extra } = {}) => fetch(`${base}${path}`, {
    redirect: 'manual', method: method ?? (form ? 'POST' : 'GET'),
    body: form ? new URLSearchParams(form) : undefined,
    headers: { ...(form || method === 'POST' ? { origin } : {}), ...(cookie ? { cookie } : {}), ...extra },
  })
  const val = (r, name) => r.headers.getSetCookie().find(c => c.startsWith(`${name}=`))?.split(';')[0]
  for (const path of ['/_nhealth', '/api/health', '/api/ai/health', '/owner/login']) assert.equal((await request(path)).status, 200, path)
  for (const path of ['/_owner_auth_check', '/internal/check', '/api/config', '/api/ai/config']) assert.equal((await request(path)).status, 404, path)
  const guest = await request('/zh-CN')
  assert.equal(guest.status, 303)
  assert.equal(guest.headers.get('location'), '/owner/login')
  const identityHeaders = { 'x-aitoearn-owner-session': '1', authorization: 'Bearer fixture', 'x-api-key': 'fixture' }
  for (const path of ['/api/user/mine', '/api/agent/tasks']) assert.equal((await request(path, { extra: identityHeaders })).status, 401, path)
  const pair = await request('/owner/pair', { method: 'POST' })
  assert.equal(pair.status, 303)
  const pairCookie = val(pair, '__Host-aito-pair')
  assert.ok(pairCookie)
  const label = (await (await request('/owner/setup', { cookie: pairCookie })).text()).match(/id="pairing-label">([A-F0-9]{16})</)?.[1]
  assert.ok(label)
  await approve(label)
  const password = randomBytes(24).toString('base64url')
  const setup = await request('/owner/setup', { cookie: pairCookie, form: { password, confirmation: password } })
  assert.equal(setup.status, 303)
  assert.equal((await request('/owner/pair', { method: 'POST' })).status, 404)
  const login = await request('/owner/login', { form: { username: 'admin', password } })
  assert.equal(login.status, 303)
  assert.ok(login.headers.getSetCookie().some(c => /^__Host-aito-session=/.test(c) && /; Path=\/; Secure; HttpOnly; SameSite=Strict/.test(c)))
  const cookie = val(login, '__Host-aito-session')
  assert.ok(cookie)
  const app = await request('/zh-CN', { cookie, extra: identityHeaders })
  assert.equal(app.status, 200)
  assert.match(app.headers.get('cache-control') ?? '', /no-store/)
  assert.deepEqual(await app.json(), { verified: true, credentialHeadersAbsent: true })
  for (const [path, route] of [['/api/user/mine?limit=1', '/user/mine?limit=1'], ['/api/agent/tasks?limit=1', '/agent/tasks?limit=1']]) {
    const api = await request(path, { cookie, extra: identityHeaders })
    assert.equal(api.status, 200)
    assert.equal(api.headers.get('x-aitoearn-backend-authorization'), null)
    assert.deepEqual(await api.json(), { route, authorized: true, credentialHeadersAbsent: true })
  }
  for (const path of ['/api/config', '/api/Config', '/api/ai/config', '/api/ai/Config', '/api/internal/']) {
    assert.equal((await request(path, { cookie })).status, 404, path)
  }
  assert.equal((await request('/api/user/mine', { cookie, form: {}, extra: { origin: 'https://foreign.example' } })).status, 403)
  assert.equal((await request('/api/user/mine', { cookie, extra: { 'sec-fetch-site': 'same-site' } })).status, 403)
  assert.equal((await request('/owner/signout', { cookie, method: 'POST' })).status, 303)
  assert.equal((await request('/api/user/mine', { cookie })).status, 401)
  assert.equal((await request('/zh-CN', { cookie })).status, 303)
}
