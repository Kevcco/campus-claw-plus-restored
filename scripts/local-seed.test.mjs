import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import test from 'node:test'
import { aliases, createSeedHandler, credentialsFromSeed, digest, ticketConsumer } from './local-seed-adapter.mjs'
import { assertLoopbackBinding, localSeedOverlay, pairPage } from './local-seed-install.mjs'

const origin = 'https://campus.test:8443'
const seed = { users: aliases.map((username, index) => ({
  username, role: index === 0 ? 'teacher' : 'student', password: randomBytes(18).toString('base64url'),
})) }

test('FPS-SC-06 local overlay exposes no independent port or secrets and preserves the default template', () => {
  const base = readFileSync('deploy/identity/nginx.conf.template', 'utf8')
  const { nginx, overlay } = localSeedOverlay({ base, root: '/repo', state: '/state', info: { url: origin }, nodeImage: 'pinned' })
  assert.doesNotMatch(base, /local-seed|9443/)
  assert.match(nginx, /listen 127\.0\.0\.1:9443 ssl/)
  assert.match(nginx, /proxy_set_header X-Local-Source \$remote_addr/)
  assert.equal(overlay.services['local-seed'].network_mode, 'service:frontend')
  assert.equal(overlay.services['local-seed'].ports, undefined)
  assertLoopbackBinding('{"443/tcp":[{"HostIp":"127.0.0.1","HostPort":"8443"}]}', 8443)
  assert.throws(() => assertLoopbackBinding('{"443/tcp":[{"HostIp":"0.0.0.0","HostPort":"8443"}]}', 8443))
  const ticket = randomBytes(32).toString('base64url')
  const page = pairPage(origin, ticket)
  assert.match(page, /method="post" action="https:\/\/campus\.test:8443\/local-seed\/pair"/)
  assert.match(page, new RegExp('name="ticket" value="' + ticket + '"'))
})

test('FPS-SC-04/05/06 pairing, authorization, canonical role and shared upstream outcomes', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-seed-test-'))
  const path = join(dir, 'ticket.json')
  let time = Date.now()
  let available = true
  let upstreamStatus = 200
  const calls = []
  const ticket = randomBytes(32).toString('base64url')
  writeFileSync(path, JSON.stringify({ digest: digest(ticket), expires: time + 120_000 }))
  const server = http.createServer(createSeedHandler({ origin, now: () => time,
    consumeTicket: ticketConsumer(path, () => time), readSeed: () => {
      if (!available) throw new Error('Unavailable')
      return credentialsFromSeed(seed)
    },
    login: async (account, source) => {
      calls.push({ account, source })
      return { status: upstreamStatus, headers: { 'Retry-After': '17' }, body: '{}' }
    },
  }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
    try { unlinkSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
    rmdirSync(dir)
  })
  function request(route, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: '/local-seed/' + route,
        method, headers: { Host: new URL(origin).host, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers } }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }))
      })
      req.on('error', reject)
      req.end(body)
    })
  }
  const pair = originHeader => request('pair', { method: 'POST', body: 'ticket=' + ticket,
    headers: { Origin: originHeader, 'Sec-Fetch-Mode': 'navigate', 'Content-Type': 'application/x-www-form-urlencoded' } })
  assert.equal((await request('options')).status, 403)
  assert.equal((await pair('https://elsewhere.invalid')).status, 403)
  const accepted = await pair('null')
  assert.equal(accepted.status, 303)
  assert.equal(accepted.headers.location, '/login')
  assert.match(accepted.headers['set-cookie'][0], /Path=\/local-seed\/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict/)
  assert.equal((await pair('null')).status, 403)
  const headers = { Cookie: accepted.headers['set-cookie'][0].split(';')[0], 'Sec-Fetch-Site': 'same-origin' }
  const options = await request('options', { headers })
  assert.equal(options.status, 200)
  const parsed = JSON.parse(options.body)
  assert.deepEqual(Object.keys(parsed).sort(), ['aliases', 'csrf'])
  assert.deepEqual(parsed.aliases, aliases)
  assert.equal(options.headers['cache-control'], 'no-store')
  const select = (body, extra = {}) => request('login', { method: 'POST', body, headers: {
    ...headers, Origin: origin, 'Content-Type': 'application/json', 'X-Local-CSRF': parsed.csrf,
    'X-Local-Source': '127.0.0.1', ...extra,
  } })
  assert.equal((await select('{"alias":"teacher"}', { 'X-Local-CSRF': '' })).status, 403)
  assert.equal((await select('{"alias":"teacher"}', { Origin: 'https://elsewhere.invalid' })).status, 403)
  assert.equal((await select('{"alias":"teacher","role":"teacher"}')).status, 400)
  assert.equal((await select('{"alias":"teacher","alias":"student"}')).status, 400)
  assert.equal((await select(' '.repeat(1025))).status, 413)
  assert.equal(calls.length, 0)
  for (const alias of aliases) assert.equal((await select(JSON.stringify({ alias }))).status, 200)
  assert.deepEqual(calls.map(call => call.account.username), aliases)
  upstreamStatus = 401
  const rejected = await select('{"alias":"teacher"}')
  assert.equal(rejected.status, 401)
  assert.equal(rejected.headers['set-cookie'], undefined)
  upstreamStatus = 429
  const limited = await select('{"alias":"teacher"}')
  assert.equal(limited.status, 429)
  assert.equal(limited.headers['retry-after'], '17')
  available = false
  assert.equal((await request('options', { headers })).status, 503)
  assert.equal((await select('{"alias":"teacher"}')).status, 503)
  time += 1_800_000
  assert.equal((await request('options', { headers })).status, 403)
  writeFileSync(path, JSON.stringify({ digest: digest(ticket), expires: time }))
  assert.equal((await pair('null')).status, 403)
})
