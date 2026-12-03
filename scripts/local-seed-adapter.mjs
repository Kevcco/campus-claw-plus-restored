import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, unlinkSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { pathToFileURL } from 'node:url'

export const aliases = Object.freeze(['teacher', 'student', 'student-b'])
export const ticketLifetime = 120_000
const grantLifetime = 1_800_000
const cookie = 'campus_local'
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
export const digest = value => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('base64url')

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', ...headers })
  res.end(body === undefined ? undefined : JSON.stringify(body))
}

async function readBody(req) {
  let length = 0
  const parts = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > 1024) return null
    parts.push(chunk)
  }
  return Buffer.concat(parts).toString('utf8')
}

export function credentialsFromSeed(seed) {
  if (!Array.isArray(seed?.users)) throw new Error('Missing local accounts')
  return new Map(aliases.map(alias => {
    const matches = seed.users.filter(user => user?.username === alias)
    if (matches.length !== 1 || matches[0].role !== (alias === 'teacher' ? 'teacher' : 'student') ||
      typeof matches[0].password !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(matches[0].password)) {
      throw new Error('Invalid local accounts')
    }
    return [alias, { username: alias, password: matches[0].password }]
  }))
}

export function ticketConsumer(path, now) {
  return candidate => {
    try {
      const entry = JSON.parse(readFileSync(path, 'utf8'))
      if (entry.expires <= now() || entry.expires > now() + ticketLifetime ||
        !/^[a-f0-9]{64}$/.test(entry.digest) ||
        !timingSafeEqual(Buffer.from(entry.digest, 'hex'), Buffer.from(digest(candidate), 'hex'))) return false
      unlinkSync(path)
      return true
    } catch { return false }
  }
}

export function createSeedHandler({ origin, readSeed, consumeTicket, login, now = Date.now }) {
  const host = new URL(origin).host
  const grants = new Map()
  return async (req, res) => {
    const path = req.url
    const method = path === '/local-seed/options' ? 'GET'
      : ['/local-seed/pair', '/local-seed/login'].includes(path) ? 'POST' : undefined
    if (!method) return send(res, 404)
    if (req.headers.host !== host) return send(res, 403)
    if (req.method !== method) return send(res, 405, undefined, { Allow: method })
    const currentTime = now()
    for (const [key, grant] of grants) if (grant.expires <= currentTime) grants.delete(key)

    if (path === '/local-seed/pair') {
      if (req.headers.origin !== 'null' || req.headers['sec-fetch-mode'] !== 'navigate') return send(res, 403)
      if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') return send(res, 400)
      const body = await readBody(req)
      if (body === null) return send(res, 413)
      const candidate = /^ticket=([A-Za-z0-9_-]{43})$/.exec(body)?.[1]
      if (!candidate) return send(res, 400)
      if (!consumeTicket(candidate)) return send(res, 403)
      const grant = token()
      // The launcher needs only a small number of active browser grants.
      if (grants.size >= 16) grants.delete(grants.keys().next().value)
      grants.set(digest(grant), { csrf: token(), expires: currentTime + grantLifetime })
      return send(res, 303, undefined, {
        Location: '/login',
        'Set-Cookie': cookie + '=' + grant + '; Path=/local-seed/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict',
      })
    }

    const candidates = (req.headers.cookie ?? '').split(';').map(value => value.trim())
      .filter(value => value.startsWith(cookie + '='))
    const authorization = candidates.length === 1 ? candidates[0].slice(cookie.length + 1) : ''
    const grant = tokenPattern.test(authorization) ? grants.get(digest(authorization)) : undefined
    if (!grant || req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403)
    if (method === 'GET') {
      if (req.headers['content-length'] !== undefined || req.headers['transfer-encoding'] !== undefined) return send(res, 400)
      try { readSeed() } catch { return send(res, 503) }
      return send(res, 200, { aliases, csrf: grant.csrf })
    }
    const csrf = req.headers['x-local-csrf']
    if (req.headers.origin !== origin || typeof csrf !== 'string' || !tokenPattern.test(csrf) ||
      !timingSafeEqual(Buffer.from(grant.csrf), Buffer.from(csrf))) return send(res, 403)
    if (req.headers['content-type'] !== 'application/json') return send(res, 400)
    const raw = await readBody(req)
    if (raw === null) return send(res, 413)
    let input
    try { input = JSON.parse(raw) } catch { return send(res, 400) }
    // Match the frozen, fixed shape and reject duplicate keys.
    if (!input || !aliases.includes(input.alias) || !/^\s*\{\s*"alias"\s*:\s*"(teacher|student|student-b)"\s*\}\s*$/.test(raw)) return send(res, 400)
    const source = req.headers['x-local-source']
    if (!source || !isIP(source)) return send(res, 403)
    let account
    try { account = readSeed().get(input.alias) } catch { return send(res, 503) }
    try {
      const upstream = await login(account, source)
      res.writeHead(upstream.status, { ...upstream.headers, 'Cache-Control': 'no-store' })
      res.end(upstream.body)
    } catch { send(res, 503) }
  }
}

function callIdentity(account, source, origin, ca) {
  const body = JSON.stringify(account)
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: '127.0.0.1', port: 9443, servername: 'campus.test', ca, method: 'POST',
      path: '/api/v1/auth/login', agent: false, signal: AbortSignal.timeout(7000),
      headers: { Host: new URL(origin).host, Origin: origin, 'X-Local-Source': source,
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      const chunks = []
      let size = 0
      res.on('data', chunk => {
        size += chunk.length
        if (size > 16_384) { res.destroy(new Error('Invalid identity response')); return }
        chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        if (![200, 400, 401, 413, 429, 503, 504].includes(res.statusCode)) return reject(new Error('Invalid status'))
        const headers = Object.fromEntries(['content-type', 'x-request-id', 'retry-after', 'set-cookie']
          .filter(key => res.headers[key] !== undefined && (key !== 'set-cookie' || res.statusCode === 200))
          .map(key => [key, res.headers[key]]))
        resolve({ status: res.statusCode, headers, body: Buffer.concat(chunks) })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = process.env.LOCAL_SEED_ORIGIN
  if (!/^https:\/\/campus\.test:\d+$/.test(origin ?? '')) throw new Error('Invalid installation origin')
  // A restart discards grants and any unconsumed ticket, including process restarts in an existing container.
  const ticketPath = '/run/local-seed/ticket.json'
  try { unlinkSync(ticketPath) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const ca = readFileSync('/input/ca.pem')
  const handler = createSeedHandler({ origin, consumeTicket: ticketConsumer(ticketPath, Date.now),
    readSeed: () => credentialsFromSeed(JSON.parse(readFileSync('/input/seed.json', 'utf8'))),
    login: (account, source) => callIdentity(account, source, origin, ca) })
  http.createServer({ requestTimeout: 6000, headersTimeout: 4000, maxHeaderSize: 4096 }, (req, res) =>
    void handler(req, res).catch(() => { if (!res.headersSent) send(res, 400); else res.destroy() })
  ).listen(9791, '127.0.0.1')
}
