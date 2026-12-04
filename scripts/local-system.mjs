import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, X509Certificate,createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs'
import net from 'node:net'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { validateWiringInputs, checkWiringFiles } from './identity-compose.mjs'
import { verificationSubnets } from './verification-subnets.mjs'
import { verifyHostIngress } from './identity-host-ingress.mjs'
import { assertLoopbackBinding, localSeedOverlay, preparePairFile, ticketRegistration } from './local-seed-install.mjs'
import {prepareRuntimeContext} from './ocr-runtime-context.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const state = join(root, 'output/local-system')
const infoPath = join(state, 'installation.json')
const envText = object => Object.entries(object).map(([key, value]) => `${key}=${JSON.stringify(value.replaceAll('\\', '/'))}`).join('\n') + '\n'

// These checks also apply when resuming a saved installation; arbitrary Compose
// projects, remote bindings and paths from an edited manifest are never accepted.
export function validateInstallation(info, directory = state) {
  assert.match(info.id, /^campus-local-[a-f0-9]{12}$/)
  assert.ok(Number.isInteger(info.port) && info.port >= 1024 && info.port <= 65535)
  assert.equal(info.directory, resolve(directory))
  assert.equal(info.url, `https://campus.test:${info.port}`)
  assert.equal(info.version, 1)
  assert.ok(info.schema_target===undefined || [6,8].includes(info.schema_target),'Unknown local schema target')
  return info
}

export function installationRuntimePlan(info,action) {
  const target=info.schema_target??6
  const starting = action === 'start' || action === 'start-manual'
  if (target === 8) {
    if (starting) {
      const source = readFileSync(join(root,'backend/internal/migrations/target.go'),'utf8')
      const match = /^const Target = ([1-9][0-9]*)$/m.exec(source)
      if (!match) throw new Error('Cannot verify the current database target before local start.')
      const current = Number(match[1])
      if (current !== target) {
        throw new Error(`The Windows launcher expects schema ${target}, but this checkout builds schema ${current}. Use open/status for an existing preview or the isolated classroom drill for this checkout.`)
      }
      return {target,compose:'compose.yaml'}
    }
    const compose = 'deploy/identity/compose-schema8.yaml'
    const checksum = createHash('sha256').update(readFileSync(join(root,compose))).digest('hex')
    assert.equal(checksum,'a332c44b6e5baf77108c2ae6ee79c9572f16de9ef4c56e3bfb5728cae8e61308', 'Retained schema8 Compose drift')
    return {target,compose}
  }
  assert.equal(target,6)
  if (starting) {
    throw new Error('Existing schema6 installation needs a consistent backup and explicit upgrade. Use open/status for the existing running version.')
  }
  const contract=JSON.parse(readFileSync(join(root,'docs/contracts/ocr-runtime-activation.json'))).local_installations
  assert.equal(contract.legacy_snapshot,'deploy/identity/compose-schema6.yaml')
  assert.equal(createHash('sha256').update(readFileSync(join(root,contract.legacy_snapshot))).digest('hex'),contract.legacy_snapshot_sha256)
  return {target,compose:contract.legacy_snapshot}
}

export async function main(action = 'start') {
  assert.ok(['start', 'start-manual', 'open', 'open-firefox', 'stop', 'status'].includes(action), 'Use start, start-manual, open, open-firefox, stop or status')
  const starting = action === 'start' || action === 'start-manual'
  if (starting) {
    const installation = existsSync(infoPath) ? validateInstallation(JSON.parse(readFileSync(infoPath,'utf8'))) : {schema_target:8}
    installationRuntimePlan(installation,action)
  }
  process.chdir(root)
  mkdirSync(state, { recursive: true, mode: 0o700 })
  const lockPath = join(state, 'operation.lock')
  let lock
  try { lock = openSync(lockPath, 'wx', 0o600) } catch { throw Error('Another local system operation is running; do not start a second copy.') }
  const secrets = []
  const redact = value => secrets.reduce((text, secret) => secret ? text.replaceAll(secret, '<private>') : text, String(value))
  const records = []
  function run(label, command, args, options = {}) {
    const r = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 300000, maxBuffer: 16 << 20, windowsHide: true, ...options })
    records.push({ label, exit_code: r.status })
    if (r.status !== 0) {
      writeFileSync(join(state, 'last-error.txt'), redact((r.stdout ?? '') + (r.stderr ?? '')), { mode: 0o600 })
      throw Error(`${label} failed; see output/local-system/last-error.txt. Existing data has been retained.`)
    }
    console.log(label + ': OK')
    return r.stdout.trim()
  }
  let info, env
  try {
    if (starting) {
      try { run('Docker engine', 'docker', ['info', '--format', '{{.ServerVersion}}']) } catch {
        run('Start Docker Desktop', 'docker', ['desktop', 'start'])
        run('Docker engine', 'docker', ['info', '--format', '{{.ServerVersion}}'])
      }
    }
    if (existsSync(infoPath)) {
      info = validateInstallation(JSON.parse(readFileSync(infoPath, 'utf8')))
      installationRuntimePlan(info,action)
      const privateValues = parseEnv(readFileSync(join(state, 'private.env'), 'utf8'))
      secrets.push(...Object.values(privateValues), readFileSync(join(state, 'root-password'), 'utf8'))
      env = parseEnv(readFileSync(join(state, 'compose.env'), 'utf8'))
      assert.equal(resolve(env.IDENTITY_STATE_DIR), state)
      assert.equal(env.IDENTITY_PROXY_NETWORK, info.id)
      assert.equal(env.IDENTITY_HTTPS_HOST, 'campus.test')
      assert.equal(env.IDENTITY_HTTPS_PORT, String(info.port))
      assert.equal(resolve(env.HTTPS_CERT_FILE), join(state, 'https.pem'))
      assert.equal(resolve(env.HTTPS_KEY_FILE), join(state, 'https.key'))
      if (Date.parse(new X509Certificate(readFileSync(join(state, 'https.pem'))).validTo) < Date.now() + 86400000) throw Error('Local certificate needs renewal; existing credentials and data are retained. Do not recreate the installation.')
    } else {
      assert.ok(starting, 'Start the local system before opening it')
      // Never overwrite a partially prepared installation or silently attach a
      // fresh credential set to an existing database volume.
      assert.deepEqual(readdirSync(state).sort(), ['operation.lock'], 'Incomplete local installation exists; preserve it and repair the specific failure')
      const id = 'campus-local-' + randomBytes(6).toString('hex')
      const port = await availablePort(8443).catch(error => {
        if (error.code !== 'EADDRINUSE') throw error
        return availablePort(0)
      })
      const ids = run('Read network inventory', 'docker', ['network', 'ls', '-q']).split(/\s+/)
      const ranges = run('Read allocated subnets', 'docker', ['network', 'inspect', '--format', '{{range .IPAM.Config}}{{.Subnet}} {{end}}', ...ids])
      const [proxy, data, ingress, parser,ocr] = verificationSubnets([...ranges.matchAll(/\d+\.\d+\.\d+\.\d+\/\d+/g)].map(m => m[0]), 5)
      const { goImage } = JSON.parse(readFileSync('scripts/toolchain.json', 'utf8'))
      run('Prepare local certificates and database credentials', 'docker', ['run', '--rm', '--network', 'none', '-e', 'GOTOOLCHAIN=local', '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '--mount', `type=bind,source=${join(root, 'scripts/local-system-certificates.go')},target=/prepare.go,readonly`, '--mount', `type=bind,source=${state},target=/state`, goImage, 'go', 'run', '/prepare.go', '/state'])
      const values = parseEnv(readFileSync(join(state, 'private.env'), 'utf8'))
      secrets.push(...Object.values(values), readFileSync(join(state, 'root-password'), 'utf8'))
      env = { HTTP_PORT: '18080', IDENTITY_STATE_DIR: state, IDENTITY_PROXY_NETWORK: id, IDENTITY_PROXY_IP: proxy.replace('.0/24', '.254'), IDENTITY_HTTPS_HOST: 'campus.test', IDENTITY_HTTPS_PORT: String(port), HTTPS_CERT_FILE: join(state, 'https.pem'), HTTPS_KEY_FILE: join(state, 'https.key'), DOCUMENT_PARSER_URL: 'http://document-parser:8091', DOCUMENT_PARSER_TOKEN: values.DOCUMENT_PARSER_TOKEN,DOCUMENT_OCR_URL:'http://document-ocr:8092',DOCUMENT_OCR_TOKEN:values.DOCUMENT_OCR_TOKEN }
      info = { version: 1, schema_target:8, id, directory: state, port, url: `https://campus.test:${port}`, created_at: new Date().toISOString(), proxy_subnet: proxy }
      const backend = { MYSQL_DSN: values.MYSQL_DSN, MYSQL_CA_FILE: values.MYSQL_CA_FILE, AUTH_TRUSTED_ORIGIN: info.url }
      writeFileSync(join(state, 'backend.env'), envText(backend), { mode: 0o600 })
      writeFileSync(join(state, 'admin.env'), envText(Object.fromEntries(['MYSQL_DSN', 'MYSQL_MIGRATION_DSN', 'MYSQL_CA_FILE'].map(k => [k, values[k]]))), { mode: 0o600 })
      writeFileSync(join(state, 'compose.env'), envText(env), { mode: 0o600 })
      writeFileSync(join(state, 'override.json'), JSON.stringify({ services: Object.fromEntries(['mysql', 'backend', 'frontend', 'document-parser','document-ocr'].map(service => [service, { restart: 'unless-stopped' }])), networks: { data: { ipam: { config: [{ subnet: data }] } }, ingress: { ipam: { config: [{ subnet: ingress }] } }, document_parse: { ipam: { config: [{ subnet: parser }] } },document_ocr:{ipam:{config:[{subnet:ocr}]}} } }, null, 2))
      const users = [
        { username: 'teacher', role: 'teacher', class_keys: ['class-a', 'class-b'] },
        { username: 'student', role: 'student', class_keys: ['class-a'] },
        { username: 'student-b', role: 'student', class_keys: ['class-b'] },
      ].map(user => ({ ...user, password: randomBytes(18).toString('base64url') }))
      writeFileSync(join(state, 'seed.json'), JSON.stringify({ classes: [{ key: 'class-a', name: '软件工程一班' }, { key: 'class-b', name: '软件工程二班' }], users }), { mode: 0o600 })
      writeFileSync(infoPath, JSON.stringify(info, null, 2))
      run('Create dedicated internal proxy network', 'docker', ['network', 'create', '--label', `campus.local-system=${id}`, '--internal', '--subnet', proxy, id])
    }
    validateWiringInputs(env); checkWiringFiles(env)
    const seedPath = join(state, 'seed.json')
    const seed = existsSync(seedPath) ? JSON.parse(readFileSync(seedPath, 'utf8')) : undefined
    if (seed) secrets.push(...seed.users.map(user => user.password))
    // Verify network ownership before any Compose operation, including stop.
    const network = JSON.parse(run('Verify local network ownership', 'docker', ['network', 'inspect', info.id]))[0]
    assert.equal(network.Labels['campus.local-system'], info.id)
    assert.equal(network.Internal, true)
    const overlayPath = join(state, 'seed-overlay.json')
    let enableSeed = existsSync(overlayPath)
    const runtime=installationRuntimePlan(info,action)
    const compose = (args, options = {}) => run('Local system ' + args[0], 'docker',
      ['compose','--project-directory',root, '--project-name', info.id, '--env-file', join(state, 'compose.env'), '-f', join(root, runtime.compose),
        '-f', join(state, 'override.json'), ...(enableSeed ? ['-f', overlayPath] : []), ...args],
      { ...options, env: { ...process.env, ...env } })
    if (action === 'stop') { compose(['stop', '--timeout', '15']); console.log('Stopped. Accounts and uploaded files remain saved.'); return }
    if (action === 'status') { console.log(compose(['ps', '--format', 'table'])); return }
    if (starting) {
      prepareRuntimeContext()
      if (enableSeed) compose(['stop', 'local-seed'])
      enableSeed = action === 'start' && !!seed
      if (enableSeed) {
        const { nodeImage } = JSON.parse(readFileSync('scripts/toolchain.json', 'utf8'))
        const { nginx, config, overlay } = localSeedOverlay({
          base: readFileSync('deploy/identity/nginx.conf.template', 'utf8'), root, state, info, nodeImage,
        })
        writeFileSync(config, nginx, { mode: 0o600 })
        writeFileSync(overlayPath, JSON.stringify(overlay), { mode: 0o600 })
      } else if (existsSync(overlayPath)) unlinkSync(overlayPath)
      if (enableSeed) {
        const ports = JSON.parse(compose(['config', '--format', 'json'])).services.frontend.ports
        assert.equal(ports.length, 1)
        assert.equal(ports[0].host_ip, '127.0.0.1')
        assert.equal(ports[0].target, 443)
        assert.equal(String(ports[0].published), String(info.port))
      }
      compose(['--profile', 'tools', 'build', 'mysql', 'admin', 'backend', 'frontend', 'document-parser','document-ocr'])
      compose(['up', '-d', '--wait', '--wait-timeout', '150', 'mysql'])
      // Explicit offline administration; the normal server still never does DDL.
      compose(['run', '--rm', '-T', 'admin', 'migrate'])
      compose(['run', '--rm', '-T', 'admin', 'check'])
      if (seed) compose(['run', '--rm', '-T', 'admin', 'initialize'], { input: JSON.stringify(seed) })
      compose(['up', '-d', '--wait', '--wait-timeout', '150', 'backend', 'frontend', 'document-parser','document-ocr'])
      if (enableSeed) {
        try { compose(['up', '-d', '--no-deps', '--force-recreate', '--wait', '--wait-timeout', '30', 'local-seed']) }
        catch { console.log('Local shortcuts are unavailable. You can still sign in manually.') }
      }
    }
    const health = await verifyHostIngress(info.port, state)
    writeFileSync(join(state, 'health.json'), JSON.stringify({ at: new Date().toISOString(), ...health, operations: records }, null, 2))
    const access = ['CampusClawPlus 本地资料系统', '', '地址：' + info.url, '请使用“打开系统.cmd”打开专用浏览器。体验账号授权 30 分钟有效，过期后重新打开即可。', '', ...(seed?.users ?? []).map(user => `${user.role === 'teacher' ? '教师' : '学生'}账号：${user.username}\n密码：${user.password}\n`), '班级一 ID：1；班级二 ID：2（由本安装首次初始化生成）', runtime.target===8 ? '教师可以上传 TXT、PDF、.docx、PNG 和 JPEG；扫描资料须显式识别、逐页校对并发布，本班学生才可检索校对正文、查看固定版本出处和下载原件。' : '教师可以上传 TXT、文本 PDF、普通 .docx；学生可以搜索、查看出处和下载。', runtime.target===8 ? 'AI 批改和语义检索尚未接入。' : '此为保留的6版运行；扫描 PDF 当前显示“待文字识别”。OCR 校对、AI 批改和语义检索尚未接入。', '', '数据保存在本安装的独立数据库卷。停止系统或重启电脑不会清空资料。', '账号和此文件仅限本机使用；不要加入 Git 或分享整个 output/local-system 目录。'].join('\n')
    if (seed) writeFileSync(join(state, '使用说明与账号.txt'), access, { mode: 0o600 })
    console.log(`System ready: ${info.url}\nAccounts: output/local-system/使用说明与账号.txt`)
    function browserEntry() {
      if (!enableSeed || !seed) return info.url
      try {
        const frontend = compose(['ps', '-q', 'frontend'])
        assert.match(frontend, /^[a-f0-9]{12,64}$/)
        assertLoopbackBinding(run('Verify the local HTTPS port binding', 'docker',
          ['inspect', '--format', '{{json .HostConfig.PortBindings}}', frontend]), info.port)
        return preparePairFile(info.url, entry => compose(ticketRegistration, { input: JSON.stringify(entry) }))
      } catch { console.log('Local shortcuts are unavailable. You can still sign in manually.'); return info.url }
    }
    if (action === 'open') {
      assert.equal(process.platform, 'win32', 'Open the local installation in Google Chrome on Windows')
      const chrome = [join(process.env.ProgramFiles ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'), join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'), join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe')].find(existsSync)
      assert.ok(chrome, 'Google Chrome is not installed. Existing files and accounts are retained.')
      // A dedicated profile resolves only the local hostname without modifying
      // Windows DNS/proxy settings. Certificate validation remains enabled.
      const child = spawn(chrome, ['--user-data-dir=' + join(state, 'chrome-profile'), '--no-first-run', '--no-default-browser-check', '--no-proxy-server', '--host-resolver-rules=MAP campus.test 127.0.0.1', '--new-window', browserEntry()], { detached: true, stdio: 'ignore', windowsHide: false }); child.unref()
    }
    if (action === 'open-firefox') {
      assert.equal(process.platform, 'win32', 'Open the configured trusted browser on this Windows installation')
      const cache = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
      const candidates = existsSync(cache) ? readdirSync(cache).filter(name => /^firefox-\d+$/.test(name)).sort((a, b) => Number(b.slice(8)) - Number(a.slice(8))) : []
      const runtime = candidates.map(name => join(cache, name, 'firefox')).find(path => existsSync(join(path, 'firefox.exe')))
      assert.ok(runtime, 'Firefox runtime is unavailable; preserve the installation and configure a trusted browser')
      const profile = join(state, 'browser-profile')
      if (!existsSync(join(profile, 'cert9.db'))) run('Trust only this local installation in its separate browser', 'python', ['scripts/local-system-trust.py', runtime, profile, join(state, 'ca.pem')])
      writeFileSync(join(profile, 'user.js'), Object.entries({ 'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0, 'security.enterprise_roots.enabled': false, 'browser.shell.checkDefaultBrowser': false, 'browser.startup.homepage_override.mstone': 'ignore', 'browser.sessionstore.resume_from_crash': false }).map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join('\n'))
      const child = spawn(join(runtime, 'firefox.exe'), ['-no-remote', '-profile', profile, browserEntry()], { detached: true, stdio: 'ignore', windowsHide: true }); child.unref()
    }
  } finally { if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath) } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv[2]).catch(error => { console.error(error.code ? 'Local system operation failed; private files and data retained.' : error.message); process.exitCode = 1 })

function availablePort(port) {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const assigned = server.address().port
      server.close(() => resolvePort(assigned))
    })
  })
}
