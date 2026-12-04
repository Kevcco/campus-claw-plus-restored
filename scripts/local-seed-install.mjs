import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { digest, ticketLifetime } from './local-seed-adapter.mjs'

const route = `        location ^~ /local-seed/ {
            client_max_body_size 1k;
            proxy_pass http://127.0.0.1:9791;
            proxy_set_header Host $http_host;
            proxy_set_header X-Local-Source $remote_addr;
            proxy_connect_timeout 1s;
            proxy_read_timeout 8s;
            add_header Cache-Control no-store always;
        }
        sub_filter '</head>' '<meta name="campus-local-seed" content="1"></head>';
        sub_filter_once on;
`

const upstream = `    server {
        listen 127.0.0.1:9443 ssl;
        server_name campus.test;
        ssl_certificate /run/https/cert.pem;
        ssl_certificate_key /run/https/key.pem;
        ssl_protocols TLSv1.2 TLSv1.3;
        location = /api/v1/auth/login {
            proxy_pass http://backend:\${HTTP_PORT};
            proxy_set_header Host $http_host;
            proxy_set_header X-Real-IP $http_x_local_source;
            proxy_set_header X-Forwarded-For "";
            proxy_set_header X-Forwarded-Proto https;
            proxy_connect_timeout 3s;
            proxy_read_timeout 7s;
        }
        location / { return 404; }
    }
`

export function localSeedOverlay({ base, root, state, info, nodeImage }) {
  assert.equal(base.split('        location / { try_files').length, 2)
  const nginx = base.replace('        location / { try_files', route + '        location / { try_files')
    .replace(/}\s*$/, upstream + '}\n')
  const config = join(state, 'seed-nginx.conf.template')
  const mount = (source, target) => ({ type: 'bind', source, target, read_only: true, bind: { create_host_path: false } })
  return {
    nginx, config,
    overlay: { services: {
      frontend: { volumes: [mount(config, '/etc/nginx/templates/nginx.conf.template')] },
      'local-seed': {
        image: nodeImage, entrypoint: ['node', '/app/adapter.mjs'],
        environment: { LOCAL_SEED_ORIGIN: info.url },
        network_mode: 'service:frontend', depends_on: ['frontend'],
        user: '1000:1000', read_only: true, cap_drop: ['ALL'],
        security_opt: ['no-new-privileges:true'], tmpfs: ['/run/local-seed:rw,noexec,nosuid,nodev,uid=1000,gid=1000,mode=0700,size=1m'],
        volumes: [mount(join(root, 'scripts/local-seed-adapter.mjs'), '/app/adapter.mjs'),
          mount(join(state, 'seed.json'), '/input/seed.json'), mount(join(state, 'ca.pem'), '/input/ca.pem')],
        restart: 'unless-stopped', mem_limit: '96m', pids_limit: 32,
        healthcheck: { test: ['CMD', 'node', '-e', "fetch('http://127.0.0.1:9791/').then(r=>{if(r.status!==404)process.exit(1)}).catch(()=>process.exit(1))"],
          interval: '2s', timeout: '2s', retries: 8 },
      },
    } },
  }
}

export function assertLoopbackBinding(published, port) {
  assert.deepEqual(JSON.parse(published), { '443/tcp': [{ HostIp: '127.0.0.1', HostPort: String(port) }] })
}

export const ticketRegistration = [
  'exec', '-T', 'local-seed', 'node', '-e',
  "const fs=require('node:fs');const dir='/run/local-seed/';const entry=JSON.parse(fs.readFileSync(0,'utf8'));if(!/^[a-f0-9]{64}$/.test(entry.digest)||!Number.isSafeInteger(entry.expires)||entry.expires<=Date.now()||entry.expires>Date.now()+120000)process.exit(1);fs.writeFileSync(dir+'pending.json',JSON.stringify(entry),{mode:0o600});fs.renameSync(dir+'pending.json',dir+'ticket.json')",
]

export function pairPage(origin, ticket) {
  assert.match(origin, /^https:\/\/campus\.test:\d+$/)
  assert.match(ticket, /^[A-Za-z0-9_-]{43}$/)
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>打开 CampusClawPlus</title>
<form method="post" action="${origin}/local-seed/pair" autocomplete="off">
<input type="hidden" name="ticket" value="${ticket}"><button>打开系统</button></form>
<script>document.forms[0].requestSubmit()</script></html>`
}

export function preparePairFile(origin, register) {
  const base = process.env.LOCALAPPDATA
  assert.ok(base && existsSync(base))
  for (const item of readdirSync(base, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^campus-pair-[\w-]{6}$/.test(item.name)) continue
    const dir = join(base, item.name)
    if (lstatSync(dir).mtimeMs + ticketLifetime < Date.now()) removePairFile(dir)
  }
  const dir = mkdtempSync(join(base, 'campus-pair-'))
  try {
    const who = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
    const sid = who.stdout?.match(/S-1-[\d-]+/)?.[0]
    assert.ok(who.status === 0 && sid)
    const acl = spawnSync('icacls.exe', [dir, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'], { windowsHide: true })
    assert.equal(acl.status, 0)
    const ticket = randomBytes(32).toString('base64url')
    register({ digest: digest(ticket), expires: Date.now() + ticketLifetime })
    const file = join(dir, 'open.html')
    writeFileSync(file, pairPage(origin, ticket), { flag: 'wx', mode: 0o600 })
    const cleaner = spawn(process.execPath, ['-e', "const fs=require('node:fs');setTimeout(()=>{try{fs.unlinkSync(process.argv[1]);fs.rmdirSync(process.argv[2])}catch{}},120000)", file, dir],
      { detached: true, stdio: 'ignore', windowsHide: true })
    cleaner.unref()
    return pathToFileURL(file).href
  } catch (error) {
    removePairFile(dir)
    throw error
  }
}

function removePairFile(dir) {
  try { unlinkSync(join(dir, 'open.html')) } catch (error) { if (error.code !== 'ENOENT') return }
  try { rmdirSync(dir) } catch { /* Keep files outside our single-use form. */ }
}
