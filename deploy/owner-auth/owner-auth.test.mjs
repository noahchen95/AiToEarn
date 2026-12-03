import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'

const origin = 'https://owner.example.test'
const testPassword = 'synthetic example password #39'

async function fixture(t) {
  const { openStore, createServer, openSetup } = await import('./server.mjs')
  const folder = mkdtempSync(join(tmpdir(), 'owner-auth-'))
  let now = 1781000000
  const path = join(folder, 'state.sqlite')
  const secret = randomBytes(32).toString('hex')
  const db = openStore(path)
  const server = createServer({ db, origin, secret, ownerId: 'aaaaaaaaaaaaaaaaaaaaaaaa', now: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); rmSync(folder, { recursive: true, force: true }) })
  const request = (path, { cookie, form, foreign = false, method, headers } = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    redirect: 'manual', method: method ?? (form ? 'POST' : 'GET'), body: form ? new URLSearchParams(form) : undefined,
    headers: { ...headers, ...(cookie ? { cookie } : {}), ...(form || method === 'POST' ? { origin: foreign ? 'https://foreign.test' : origin } : {}) },
  })
  return { request, db, path, secret, arm: () => openSetup(db, now), addTime: seconds => { now += seconds } }
}

const cookieOf = (res, name) => res.headers.getSetCookie().find(x => x.startsWith(`${name}=`))?.split(';')[0]
const labelOf = html => html.match(/id="pairing-label">([A-F0-9]{16})</)?.[1]

async function provision(t, f) {
  assert.equal(f.arm(), true)
  const res = await f.request('/owner/pair', { method: 'POST' })
  assert.equal(res.status, 303)
  const cookie = cookieOf(res, '__Host-aito-pair')
  assert.ok(cookie)
  const label = labelOf(await (await f.request('/owner/setup', { cookie })).text())
  assert.ok(label)
  const { approvePair } = await import('./server.mjs')
  const { openStore } = await import('./server.mjs')
  const operator = openStore(f.path)
  try { assert.equal(approvePair(operator, label, 1781000000), true) } finally { operator.close() }
  assert.equal((await f.request('/owner/setup', { form: { password: testPassword, confirmation: testPassword, label } })).status, 403)
  assert.equal((await f.request('/owner/setup', { cookie, form: { password: testPassword, confirmation: 'mismatch' } })).status, 400)
  const success = await f.request('/owner/setup', { cookie, form: { password: testPassword, confirmation: testPassword } })
  assert.equal(success.status, 303)
  assert.equal(success.headers.get('location'), '/owner/login')
  assert.equal((await f.request('/owner/pair', { method: 'POST' })).status, 404)
  assert.equal((await f.request('/owner/setup', { cookie, form: { password: testPassword, confirmation: testPassword } })).status, 404)
}

test('starts closed, not even a forged frontend marker grants access', async t => {
  const f = await fixture(t)
  assert.equal((await f.request('/internal/check', { headers: { authorization: 'Bearer synthetic', 'x-aitoearn-owner-session': '1' } })).status, 401)
  const login = await f.request('/owner/login')
  assert.equal(login.status, 200)
  assert.doesNotMatch(await login.text(), /href="\/owner\/setup"/)
  assert.equal(login.headers.get('cache-control'), 'no-store')
  assert.equal((await f.request('/owner/pair', { method: 'POST' })).status, 404)
  assert.equal((await f.request('/owner/setup')).status, 404)
})

test('only the approved browser can initialize; login and revocable logout work', async t => {
  const f = await fixture(t)
  await provision(t, f)
  const form = { username: 'admin', password: testPassword }
  assert.equal((await f.request('/owner/login', { form, foreign: true })).status, 403)
  assert.equal((await f.request('/owner/login', { form: { ...form, username: 'not-admin' } })).status, 401)
  const login = await f.request('/owner/login', { form })
  assert.equal(login.status, 303)
  assert.equal(login.headers.get('location'), '/zh-CN')
  const cookie = cookieOf(login, '__Host-aito-session')
  assert.ok(cookie)
  assert.match(login.headers.get('set-cookie'), /; Path=\/; Secure; HttpOnly; SameSite=Strict/)
  const check = await f.request('/internal/check', { cookie })
  assert.equal(check.status, 204)
  const bearer = check.headers.get('x-aitoearn-backend-authorization')
  assert.match(bearer, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
  const [h, p, sig] = bearer.slice(7).split('.')
  assert.equal(createHmac('sha256', f.secret).update(`${h}.${p}`).digest('base64url'), sig)
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url')).id, 'aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(login.headers.get('x-aitoearn-backend-authorization'), null)
  assert.equal((await f.request('/owner/signout', { cookie, method: 'POST', foreign: true })).status, 403)
  assert.equal((await f.request('/owner/signout', { cookie })).status, 200)
  assert.equal((await f.request('/internal/check', { cookie })).status, 204)
  assert.equal((await f.request('/owner/signout', { cookie, method: 'POST' })).status, 303)
  assert.equal((await f.request('/internal/check', { cookie })).status, 401)
})

test('expired pairing and throttled or expired sessions fail closed', async t => {
  const f = await fixture(t)
  assert.equal(f.arm(), true)
  const cookie = cookieOf(await f.request('/owner/pair', { method: 'POST' }), '__Host-aito-pair')
  f.addTime(601)
  const expired = await f.request('/owner/setup', { cookie, form: { password: testPassword, confirmation: testPassword } })
  assert.equal(expired.status, 403)
})

test('initialization closes automatically even for an approved browser', async t => {
  const f = await fixture(t)
  assert.equal(f.arm(), true)
  f.addTime(895)
  const cookie = cookieOf(await f.request('/owner/pair', { method: 'POST' }), '__Host-aito-pair')
  const label = labelOf(await (await f.request('/owner/setup', { cookie })).text())
  const { approvePair } = await import('./server.mjs')
  assert.equal(approvePair(f.db, label, 1781000895), true)
  f.addTime(6)
  assert.equal((await f.request('/owner/setup')).status, 404)
  assert.equal((await f.request('/owner/setup', { cookie, form: { password: testPassword, confirmation: testPassword } })).status, 404)
})

test('attempts are bounded independently per source, and valid sessions expire', async t => {
  const f = await fixture(t)
  await provision(t, f)
  const form = { username: 'admin', password: testPassword }
  const source = { 'x-aitoearn-login-source': '192.0.2.1' }
  const other = { 'x-aitoearn-login-source': '192.0.2.2' }
  const cookie = cookieOf(await f.request('/owner/login', { form, headers: source }), '__Host-aito-session')
  for (let i = 0; i < 12; i++) await f.request('/owner/login', { form: { ...form, password: 'wrong' }, headers: source })
  assert.equal((await f.request('/owner/login', { form, headers: source })).status, 429)
  assert.equal((await f.request('/owner/login', { form, headers: other })).status, 303)
  f.addTime(30001)
  assert.equal((await f.request('/internal/check', { cookie })).status, 401)
  assert.equal((await f.request('/owner/login', { form })).status, 303)
})