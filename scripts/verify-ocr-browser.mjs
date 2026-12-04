import assert from 'node:assert/strict'
import { createServer, request } from 'node:https'
import { request as httpRequest } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { startPreview } from '../frontend/build.mjs'
import { verificationSubnets } from './verification-subnets.mjs'

// DI-SC-11/13/18/19: explicit test-only candidate, never the user's installation.
const root = resolve('.'), id = 'campus-ocr-browser-' + randomBytes(6).toString('hex')
const dir = resolve('output/ocr-live', id), evidence = dir + '/evidence', state = dir + '/output/local-system', fixtures = dir + '/fixtures'
for (const path of [evidence, state, fixtures]) mkdirSync(path, { recursive: true })
const password = randomBytes(32).toString('base64url'), token = randomBytes(32).toString('base64url')
const envfile = dir + '/mysql.env', ocrenv = dir + '/ocr.env', network = id + '-net', edge = id + '-edge', native = id + '-native', api = id + '-api', tag = id + ':mysql'
const image = 'sha256:64fa04a29ab922c9a442aa941089ab9cebacd49baa3c220903da98da6f860cae'
const tc = JSON.parse(readFileSync('scripts/toolchain.json'))
const report = { run_id: id, exit_code: 1, scope: 'Trusted HTTPS Firefox, real identity/Target8/native OCR/SQL with explicit test-build page. Default production remains Target6.', native_image: image, results: [], responses: [], replay: {} }
const docker = (args, timeout = 120000) => spawnSync('docker', args, { encoding: 'utf8', timeout, maxBuffer: 12 << 20, env: { ...process.env, MYSQL_PWD: password, DOCUMENT_PARSER_TOKEN: token } })
function run(label, args, timeout) { const r = docker(args, timeout); report.results.push({ label, exit_code: r.status }); assert.equal(r.status, 0, label + ': ' + (r.stderr ?? '').replaceAll(password, '<redacted>').replaceAll(token, '<redacted>').slice(-900)); return r.stdout.trim() }
const pause = () => new Promise(r => setTimeout(r, 200))
let preview, tls, go, browser, goText = '', pending
try {
  for (const [source, target] of [
    ['document-parser/testdata/ocr-v1/pdf/development-positive.pdf', 'development-positive.pdf'],
    ['document-parser/testdata/ocr-v1/development-positive/dev-01.png', 'original.png'],
    ['document-parser/testdata/ocr-v1/development-positive/dev-02.jpg', 'original.jpg'],
  ]) copyFileSync(source, fixtures + '/' + target)
  run('private temporary certificate generation', ['run', '--rm', '--network', 'none', '-e', 'GOTOOLCHAIN=local', '--mount', `type=bind,source=${root + '/scripts'},target=/scripts,readonly`, '--mount', `type=bind,source=${state},target=/state`, '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', tc.goImage, 'go', 'run', '/scripts/local-system-certificates.go', '/state'])
  preview = await startPreview({ mode: 'samples', port: 0 })
  let apiPort
  tls = createServer({ key: readFileSync(state + '/https.key'), cert: readFileSync(state + '/https.pem') }, (req, res) => {
    const isAPI = req.url.startsWith('/api/')
    const upstream = (isAPI ? request : httpRequest)({ hostname: '127.0.0.1', port: isAPI ? apiPort : preview.port, path: req.url, method: req.method, headers: req.headers,
      ...(isAPI ? { ca: readFileSync(evidence + '/api-cert.pem'), servername: 'example.com', rejectUnauthorized: true } : {}) }, response => {
      const parts = []
      response.on('data', part => parts.push(part))
      response.on('end', () => {
        const body = Buffer.concat(parts)
        if (isAPI && !req.url.startsWith('/api/v1/auth/') && req.url !== '/api/v1/me' && response.headers['content-type']?.startsWith('application/json')) {
          try { report.responses.push({ method: req.method, path: req.url, status: response.statusCode, body: JSON.parse(body) }) } catch {}
        }
        if (req.method === 'POST' && /\/ocr-reviews$/.test(req.url) && response.statusCode === 201) {
          if (existsSync(evidence + '/drop-review')) {
            unlinkSync(evidence + '/drop-review'); pending = { key: req.headers['idempotency-key'], body: Buffer.concat(input) }
            // The browser driver aborts its intercepted fetch only after this
            // real 201 is fully read. A raw socket reset lets some browsers
            // transparently resend POSTs inside their HTTP stack.
            report.replay.first_committed_status = 201
          } else if (pending) { report.replay.same_key = pending.key === req.headers['idempotency-key']; report.replay.same_body = pending.body.equals(Buffer.concat(input)); report.replay.replayed_status = 201; pending = undefined }
        }
        res.writeHead(response.statusCode, response.headers); res.end(body)
      })
    })
    const input = []
    req.on('data', part => input.push(part)); req.pipe(upstream)
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Cache-Control': 'no-store' }); res.end() })
  })
  await new Promise(r => tls.listen(0, '127.0.0.1', r))
  const origin = `https://campus.test:${tls.address().port}`
  writeFileSync(evidence + '/origin.txt', origin)
  writeFileSync(envfile, 'MYSQL_ROOT_PASSWORD=' + password + '\n', { mode: 0o600 }); writeFileSync(ocrenv, 'DOCUMENT_PARSER_TOKEN=' + token + '\n', { mode: 0o600 })
  const ids = run('current owned-network exclusions', ['network', 'ls', '-q']).split(/\s+/).filter(Boolean)
  const occupied = run('actual network subnets', ['network', 'inspect', '--format', '{{range .IPAM.Config}}{{.Subnet}} {{end}}', ...ids]).split(/\s+/).filter(Boolean)
  const [subnet, edgeSubnet] = verificationSubnets(occupied, 2)
  run('exclusive internal network', ['network', 'create', '--internal', '--subnet', subnet, network]); report.subnet = subnet
  run('loopback-published test ingress network', ['network', 'create', '--subnet', edgeSubnet, edge])
  run('pinned MySQL build', ['build', '-t', tag, 'deploy/identity/mysql'])
  const mysql = run('actual MySQL artifact', ['image', 'inspect', '--format', '{{.Id}}', tag]); report.mysql_image = mysql
  run('owned MySQL create', ['create', '--name', id, '--network', edge, '--memory', '1g', '--memory-swap', '1g', '--cpus', '1', '-p', '127.0.0.1::8095', '--mount', 'type=tmpfs,destination=/var/lib/mysql', '--env-file', envfile, mysql])
  run('private OCR network attachment', ['network', 'connect', network, id])
  run('owned MySQL start', ['start', id])
  apiPort = Number(run('loopback-only API port', ['inspect', '--format', '{{(index (index .NetworkSettings.Ports "8095/tcp") 0).HostPort}}', id]))
  let ready = false
  for (let n = 0; n < 150; n++) { const r = docker(['exec', '-e', 'MYSQL_PWD', id, 'mysql', '-h127.0.0.1', '-uroot', '--batch', '--skip-column-names', '-e', 'SELECT 1'], 2000); if (r.status === 0 && r.stdout.trim() === '1') { ready = true; break } await pause() }
  assert.ok(ready, 'MySQL readiness')
  run('immutable native OCR start', ['run', '-d', '--name', native, '--network', network, '--network-alias', 'document-ocr', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--env-file', ocrenv, '-e', 'PYTHONPATH=/app:/opt/pdfium', '--mount', `type=bind,source=${root + '/scripts/ocr-selected-rpc-driver.py'},target=/test-driver.py,readonly`, '--entrypoint', 'python', image, '-B', '/test-driver.py'])
  go = spawn('docker', ['run', '--rm', '--name', api, '--network', 'container:' + id, '--memory', '512m', '--cpus', '1', '-e', 'MYSQL_PWD', '-e', 'DOCUMENT_PARSER_TOKEN', '-e', 'GOTOOLCHAIN=local', '--mount', `type=bind,source=${root + '/backend'},target=/src,readonly`, '--mount', `type=bind,source=${fixtures},target=/fixtures,readonly`, '--mount', `type=bind,source=${evidence},target=/evidence`, '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '-w', '/src', tc.goImage, 'go', 'test', '-tags=ocrlive', '-run=^TestOCRLiveBrowserFixture$', '-count=1', '-timeout=270s', '-v', './internal/integration/ocrpublic'], { env: { ...process.env, MYSQL_PWD: password, DOCUMENT_PARSER_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'] })
  go.stdout.on('data', d => { goText += d }); go.stderr.on('data', d => { goText += d })
  const goDone = new Promise(r => go.on('close', r))
  for (let n = 0; !existsSync(evidence + '/ready.json') && n < 300; n++) { assert.equal(go.exitCode, null, 'Go fixture stopped: ' + goText.slice(-1800)); await pause() }
  assert.ok(existsSync(evidence + '/ready.json'), 'Live fixture readiness')
  writeFileSync(dir + '/browser-config.json', JSON.stringify({ root, dir, evidence, state, origin }))
  browser = spawn('python', [root + '/scripts/verify-ocr-browser.py', dir + '/browser-config.json'], { env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let browserText = ''; browser.stdout.on('data', d => { browserText += d; process.stdout.write(d) }); browser.stderr.on('data', d => { browserText += d })
  const browserCode = await new Promise(r => browser.on('close', r)); writeFileSync(evidence + '/browser.txt', browserText)
  writeFileSync(evidence + '/browser-stop', '')
  const goCode = await goDone; writeFileSync(evidence + '/go-tests.txt', goText)
  assert.equal(browserCode, 0, 'Real browser failed; see evidence/browser.txt'); assert.equal(goCode, 0, 'Real Go fixture failed; see evidence/go-tests.txt')
  assert.deepEqual(report.replay, { first_committed_status: 201, same_key: true, same_body: true, replayed_status: 201 })
  const sql = JSON.parse(readFileSync(evidence + '/sql-summary.json')); assert.deepEqual(sql, { revisions: 6, review_keys: 3, sources: 3, succeeded_jobs: 3 }); report.sql = sql
  report.sources = ['scripts/verify-ocr-browser.mjs', 'scripts/verify-ocr-browser.py', 'backend/internal/integration/ocrpublic/live_test.go', 'backend/internal/integration/ocrpublic/http_test.go', 'frontend/src/auth/client.ts', 'frontend/src/ocr/session.ts', 'frontend/src/ocr/Pages.tsx', 'frontend/src/samples/OCRLive.tsx'].map(path => ({ path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }))
  report.exit_code = 0
} catch (e) { report.error = e.message.replaceAll(password, '<redacted>').replaceAll(token, '<redacted>'); console.error(report.error) }
finally {
  if (goText) writeFileSync(evidence + '/go-tests.txt', goText.replaceAll(password, '<redacted>').replaceAll(token, '<redacted>'))
  if (tls) await new Promise(r => tls.close(r)); if (preview) await preview.close()
  report.cleanup = []
  for (const [args, absent] of [[['rm', '-f', api], 'No such container'], [['rm', '-f', native], 'No such container'], [['rm', '-f', id], 'No such container'], [['network', 'rm', network], 'not found'], [['network', 'rm', edge], 'not found'], [['image', 'rm', tag], 'No such image']]) { const r = docker(args); const ok = r.status === 0 || (r.stderr ?? '').includes(absent); report.cleanup.push({ resource: args.at(-1), ok }); if (!ok) report.exit_code = 1 }
  for (const path of [envfile, ocrenv, state + '/private.env', state + '/root-password', state + '/initialize.sql', state + '/https.key', state + '/server.key']) if (existsSync(path)) unlinkSync(path)
  writeFileSync(dir + '/results.json', JSON.stringify(report, null, 2) + '\n'); writeFileSync(resolve('output/ocr-live/latest.json'), JSON.stringify({ dir, exit_code: report.exit_code }) + '\n')
}
process.exitCode = report.exit_code
