import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { createServer as httpServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const pairCookie = '__Host-aito-pair'
const sessionCookie = '__Host-aito-session'
const sessionAge = 8 * 3600
const pairAge = 600
const setupAge = 900
const loginWindow = 300
const loginMax = 12
const token = () => randomBytes(32).toString('base64url')
const digest = value => createHash('sha256').update(value).digest('hex')
const epoch = () => Math.floor(Date.now() / 1000)
const secretCookie = (name, value, ttl) => `${name}=${value}; Max-Age=${ttl}; Path=/; Secure; HttpOnly; SameSite=Strict`

export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS credential(id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pairing(key TEXT PRIMARY KEY,label TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, approved INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS session(key TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS setup_window(id INTEGER PRIMARY KEY CHECK(id=1), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS source_attempts(bucket INTEGER NOT NULL, source TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(bucket,source));`)
  return db
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try { const result = fn(); db.exec('COMMIT'); return result }
  catch (error) { db.exec('ROLLBACK'); throw error }
}

const setupOpen = (db, now) => Boolean(db.prepare('SELECT 1 FROM setup_window WHERE id=1 AND expires>?').get(now))

export function openSetup(db, now = epoch()) {
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM credential').get()) return false
    if (setupOpen(db, now)) return true
    db.exec('DELETE FROM pairing; DELETE FROM setup_window;')
    db.prepare('INSERT INTO setup_window VALUES(1,?)').run(now + setupAge)
    return true
  })
}

export function approvePair(db, label, now = epoch()) {
  if (!/^[A-F0-9]{16}$/.test(label)) return false
  return transaction(db, () => {
    if (!setupOpen(db, now) || db.prepare('SELECT 1 FROM credential').get()) return false
    const row = db.prepare('SELECT key FROM pairing WHERE label=? AND expires>? AND approved=0').get(label, now)
    if (!row) return false
    db.prepare('DELETE FROM pairing WHERE key<>?').run(row.key)
    return db.prepare('UPDATE pairing SET approved=1 WHERE key=?').run(row.key).changes === 1
  })
}

function cookieKey(req, name) {
  const cookies = (req.headers.cookie ?? '').split(';').map(entry => entry.trim()).filter(entry => entry.startsWith(`${name}=`))
  const value = cookies.length === 1 ? cookies[0].slice(name.length + 1) : ''
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : ''
}

function page(title, body, status = 200) {
  return [status, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} - AiToEarn</title><style>body{font:16px system-ui;background:#f5f3ff;color:#24203a;margin:0;padding:24px}main{max-width:390px;margin:8vh auto;background:white;padding:26px;border-radius:16px;box-shadow:0 6px 24px #32245c17}h1{font-size:24px}p{line-height:1.6}label{display:block;margin:12px 0}input,button{box-sizing:border-box;width:100%;padding:10px;font:inherit;border:1px solid #bbb;border-radius:8px}input{margin-top:5px}button{margin-top:10px;background:#5438a9;color:white;border:0;cursor:pointer}a{color:#5438a9}code{font-size:20px;letter-spacing:.05em}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`]
}
const loginPage = (configured, message = '', status = 200) => page('AiToEarn 管理员登录', `${message ? `<p role="alert">${message}</p>` : ''}${configured ? '<form method="post" action="/owner/login"><label>账号<input name="username" autocomplete="username" required maxlength="64"></label><label>密码<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label><button>登录</button></form>' : '<p>管理员密码尚未初始化。</p><a href="/owner/setup">首次设置</a>'}`, status)
const setupPage = (pair, message = '', status = 200) => page('AiToEarn 首次设置', `${message ? `<p role="alert">${message}</p>` : ''}${pair ? `<p>把此浏览器的配对编号发给部署管理员：<br><code id="pairing-label">${pair.label}</code></p>${pair.approved ? '<form method="post" action="/owner/setup"><label>新密码（至少 12 个字符）<input type="password" name="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><label>确认新密码<input type="password" name="confirmation" autocomplete="new-password" required minlength="12" maxlength="256"></label><button>设置密码</button></form>' : '<p>请在此页面等待批准，批准后刷新。配对编号不是密码，只有此浏览器能够完成设置。</p><a href="/owner/setup">刷新状态</a>'}` : '<p>只有部署管理员批准后，才能在发起配对的浏览器设置密码。</p><form method="post" action="/owner/pair"><button>开始配对</button></form>'}`, status)
const notice = (message, status) => page('AiToEarn', `<p>${message}</p><a href="/owner/login">返回登录</a>`, status)
const setupClosed = (status = 404) => notice('暂未开放首次设置，请联系部署管理员。', status)

function send(res, [status, body], headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    ...headers,
  })
  res.end(body)
}

async function readForm(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return null
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) return null
    chunks.push(chunk)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
}

function upstreamJwt(secret, id, time, expires) {
  const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ id, iat: time, exp: Math.min(expires, time + 60) })).toString('base64url')
  const unsigned = `${head}.${payload}`
  return `Bearer ${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`
}

export function createServer({ db, origin, secret, ownerId, now = epoch }) {
  if (new URL(origin).origin !== origin || !origin.startsWith('https://') || !/^[0-9a-f]{24}$/.test(ownerId) || !/^\S{32,}$/.test(secret)) throw new Error('Invalid deployment configuration')
  const currentPair = (req, time) => db.prepare('SELECT label,approved FROM pairing WHERE key=? AND expires>?').get(cookieKey(req, pairCookie), time)
  const session = (req, time) => db.prepare('SELECT expires FROM session WHERE key=? AND expires>?').get(cookieKey(req, sessionCookie), time)
  const credential = () => db.prepare('SELECT salt,hash FROM credential WHERE id=1').get()
  const redirect = (res, to, cookie) => send(res, [303, ''], { Location: to, ...(cookie ? { 'Set-Cookie': cookie } : {}) })
  let hashing = 0
  return httpServer({ requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 16384 }, async (req, res) => {
    try {
      const time = now()
      const path = req.url
      const method = req.method
      const configured = Boolean(credential())
      if (path === '/internal/health' && method === 'GET') return send(res, [204, ''])
      if (path === '/internal/check' && method === 'GET') {
        const record = session(req, time)
        return record ? send(res, [204, ''], { 'X-Aitoearn-Backend-Authorization': upstreamJwt(secret, ownerId, time, record.expires) }) : send(res, [401, ''])
      }
      if (!['/owner/login', '/owner/setup', '/owner/pair', '/owner/signout'].includes(path)) return send(res, [404, ''])
      if (method === 'POST' && req.headers.origin !== origin) return send(res, [403, ''])
      const initializing = !configured && setupOpen(db, time)
      if (method === 'GET' && path === '/owner/login') return session(req, time) ? redirect(res, '/zh-CN') : send(res, configured || initializing ? loginPage(configured) : setupClosed(200))
      if ((path === '/owner/setup' || path === '/owner/pair') && !initializing) return send(res, setupClosed())
      if (method === 'GET' && path === '/owner/setup') return send(res, setupPage(currentPair(req, time)))
      if (path === '/owner/signout') {
        if (method === 'GET') return session(req, time) ? send(res, page('退出 AiToEarn', '<form method="post" action="/owner/signout"><button>确认退出</button></form><p><a href="/zh-CN">取消</a></p>')) : redirect(res, '/owner/login')
        if (method === 'POST') {
          db.prepare('DELETE FROM session WHERE key=?').run(cookieKey(req, sessionCookie))
          return redirect(res, '/owner/login', secretCookie(sessionCookie, '', 0))
        }
      }
      if (method !== 'POST') return send(res, [405, ''], { Allow: 'GET, POST' })
      if (path === '/owner/pair') {
        if (configured) return send(res, [404, ''])
        if (currentPair(req, time)) return redirect(res, '/owner/setup')
        const raw = token()
        const enrolled = transaction(db, () => {
          if (credential() || !setupOpen(db, time)) return false
          db.prepare('DELETE FROM pairing WHERE expires<=?').run(time)
          if (db.prepare('SELECT COUNT(*) AS n FROM pairing').get().n >= 256) return false
          db.prepare('INSERT INTO pairing(key,label,expires) VALUES(?,?,?)').run(digest(raw), randomBytes(8).toString('hex').toUpperCase(), time + pairAge)
          return true
        })
        return enrolled ? redirect(res, '/owner/setup', secretCookie(pairCookie, raw, pairAge)) : send(res, notice('配对请求过多，请稍后再试。', 429))
      }
      if (path === '/owner/setup') {
        if (configured) return send(res, [404, ''])
        if (!currentPair(req, time)?.approved) return send(res, [403, ''])
        const form = await readForm(req)
        const password = form?.get('password') ?? ''
        if ([...password].length < 12 || Buffer.byteLength(password) > 256 || password !== form?.get('confirmation')) return send(res, setupPage(currentPair(req, time), '两次密码必须一致，且至少 12 个字符。', 400))
        if (hashing >= 2) return send(res, [429, ''])
        const salt = randomBytes(16).toString('hex')
        let hash
        hashing++
        try { hash = (await derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })).toString('hex') }
        finally { hashing-- }
        const saved = transaction(db, () => {
          const at = now()
          if (credential() || !setupOpen(db, at) || !currentPair(req, at)?.approved) return false
          db.prepare('INSERT INTO credential(id,salt,hash) VALUES(1,?,?)').run(salt, hash)
          db.exec('DELETE FROM pairing; DELETE FROM setup_window; DELETE FROM session; DELETE FROM source_attempts;')
          return true
        })
        return saved ? redirect(res, '/owner/login', secretCookie(pairCookie, '', 0)) : send(res, [403, ''])
      }
      if (!configured) return send(res, initializing ? loginPage(false, '', 403) : setupClosed(403))
      const form = await readForm(req)
      const password = form?.get('password') ?? ''
      const username = form?.get('username') ?? ''
      // Only the private gateway can reach this listener; it overwrites this header.
      const address = req.headers['x-aitoearn-login-source'] ?? ''
      const source = createHmac('sha256', secret).update(isIP(address) ? address.toLowerCase() : 'unknown').digest('hex')
      const bucket = Math.floor(time / loginWindow)
      const permitted = transaction(db, () => {
        db.prepare('DELETE FROM source_attempts WHERE bucket<?').run(bucket - 1)
        const count = db.prepare('SELECT count FROM source_attempts WHERE bucket=? AND source=?').get(bucket, source)?.count ?? 0
        if (count >= loginMax) return false
        db.prepare('INSERT INTO source_attempts VALUES(?,?,1) ON CONFLICT(bucket,source) DO UPDATE SET count=count+1').run(bucket, source)
        return true
      })
      if (!permitted || hashing >= 2) return send(res, loginPage(true, '尝试过多，请稍后重试。', 429), { 'Retry-After': '300' })
      if (!password || Buffer.byteLength(password) > 256 || username.length > 64) return send(res, loginPage(true, '账号或密码不正确。', 401))
      const record = credential()
      let actual
      hashing++
      try { actual = await derive(password, record.salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }) }
      finally { hashing-- }
      if (!timingSafeEqual(actual, Buffer.from(record.hash, 'hex')) || username !== 'admin') return send(res, loginPage(true, '账号或密码不正确。', 401))
      const raw = token()
      transaction(db, () => {
        db.prepare('DELETE FROM session WHERE expires<=? OR key=?').run(time, cookieKey(req, sessionCookie))
        db.prepare('INSERT INTO session VALUES(?,?)').run(digest(raw), time + sessionAge)
      })
      return redirect(res, '/zh-CN', secretCookie(sessionCookie, raw, sessionAge))
    }
    catch {
      if (!res.headersSent) send(res, notice('服务暂不可用。', 503))
      else res.destroy()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const db = openStore(process.env.OWNER_STATE ?? '/state/owner.sqlite')
  if (['approve', 'open-setup'].includes(process.argv[2])) {
    const opening = process.argv[2] === 'open-setup'
    const ok = opening ? openSetup(db) : approvePair(db, process.argv[3] ?? '')
    process.stdout.write(opening ? (ok ? 'SETUP_OPEN\n' : 'SETUP_NOT_OPEN\n') : (ok ? 'PAIR_APPROVED\n' : 'PAIR_NOT_APPROVED\n'))
    process.exitCode = ok ? 0 : 1
    db.close()
  }
  else {
    try {
      const deploy = JSON.parse(readFileSync('/run/owner-auth/config.json', 'utf8'))
      createServer({ db, ...deploy }).listen(3100, '0.0.0.0')
    }
    catch { process.stderr.write('OWNER_AUTH_INVALID_CONFIGURATION\n'); process.exitCode = 1; db.close() }
  }
}
