import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runStage } from './gate-runner.mjs'

const project = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const profilePath = resolve(project, 'docs/contracts/npm-audit-runtime.json')
const profile = JSON.parse(readFileSync(profilePath, 'utf8'))
const toolchain = JSON.parse(readFileSync(resolve(project, 'scripts/toolchain.json'), 'utf8'))
const inputs = ['package.json', 'package-lock.json', 'frontend/package.json', 'frontend/package-lock.json', 'tooling/openspec-glob/package.json']
const commands = ['npm audit --audit-level=high', 'npm audit --prefix frontend --audit-level=high']
const generated = ['.audit-config/user.npmrc', '.audit-config/global.npmrc', 'audit-launcher.mjs', 'expected-inputs.json']
const hash = value => createHash('sha256').update(value).digest('hex')
assert.equal(profile.status, 'owner-frozen')
assert.equal(profile.node_image, toolchain.nodeImage)
assert.equal(profile.node_major, 22)
assert.deepEqual(profile.metadata_inputs, inputs)
assert.deepEqual(profile.commands, commands)
assert.deepEqual([...profile.empty_configs, ...profile.generated_launcher_files], generated)
assert.equal(profile.registry, 'https://registry.npmjs.org/')
assert.equal(profile.strict_ssl, true)

const launcher = `import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
assert.equal(Number(process.versions.node.split('.')[0]),22)
const expected=JSON.parse(readFileSync('/audit/expected-inputs.json','utf8'))
for(const [name,digest] of Object.entries(expected)) assert.equal(createHash('sha256').update(readFileSync('/audit/'+name)).digest('hex'),digest)
console.log('Pinned audit Node '+process.version+'; exact mounted metadata verified')
const deadline=Date.now()+85000
for(const args of [['audit','--audit-level=high'],['audit','--prefix','frontend','--audit-level=high']]){
 const remaining=deadline-Date.now();if(remaining<=0)process.exit(124)
 const child=spawnSync('npm',args,{stdio:'inherit',timeout:remaining,killSignal:'SIGKILL'})
 if(child.error?.code==='ETIMEDOUT')process.exit(124)
 if(child.status!==0)process.exit(child.status??1)
}
`

// root is an internal test seam; the CLI always audits this repository.
export async function auditDependencies({ root = project } = {}) {
  const sourceRoot = realpathSync(root)
  const id = 'campus-npm-audit-' + randomBytes(6).toString('hex')
  const base = resolve(project, 'output/npm-audit')
  mkdirSync(base, { recursive: true })
  assert.equal(lstatSync(base).isSymbolicLink(), false)
  const directory = resolve(base, id), snapshot = resolve(directory, 'inputs')
  assert.ok(directory.startsWith(realpathSync(base) + sep))
  mkdirSync(snapshot, { recursive: true })
  const report = { time: new Date().toISOString(), run_id: id, scope: 'Exact metadata dependency audit in pinned Node22; original two npm commands and high threshold',
    image: profile.node_image, profile_sha256: hash(readFileSync(profilePath)), driver_sha256: hash(readFileSync(fileURLToPath(import.meta.url))),
    launcher_sha256: hash(launcher), commands, exit_code: 1, sources: [] }
  const controller = new AbortController(), cancel = () => controller.abort()
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel)
  const run = (label, args, timeout = 10000) => {
    const value = spawnSync('docker', args, { encoding: 'utf8', timeout, maxBuffer: 2 << 20 })
    writeFileSync(resolve(directory, label + '.txt'), (value.stdout ?? '') + (value.stderr ?? ''))
    if (value.status !== 0) throw new Error(label + ' failed; inspect the local npm-audit evidence')
    return value.stdout ?? ''
  }
  try {
    for (const name of inputs) {
      const source = resolve(sourceRoot, name)
      assert.ok(source.startsWith(sourceRoot + sep))
      assert.equal(lstatSync(source).isSymbolicLink(), false)
      assert.equal(lstatSync(source).isFile(), true)
      const bytes = readFileSync(source), target = resolve(snapshot, name)
      mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes)
      report.sources.push({ path: name, bytes: bytes.length, sha256: hash(bytes) })
    }
    for (const name of profile.empty_configs) {
      const target = resolve(snapshot, name); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, '')
    }
    writeFileSync(resolve(snapshot, 'audit-launcher.mjs'), launcher)
    writeFileSync(resolve(snapshot, 'expected-inputs.json'), JSON.stringify(Object.fromEntries(report.sources.map(row => [row.path, row.sha256]))) + '\n')
    const files = []
    const walk = (path, prefix = '') => { for (const item of readdirSync(path, { withFileTypes: true })) {
      assert.equal(item.isSymbolicLink(), false)
      const name = prefix + item.name
      if (item.isDirectory()) walk(resolve(path, item.name), name + '/')
      else { assert.equal(item.isFile(), true); files.push(name) }
    } }
    walk(snapshot); assert.deepEqual(files.sort(), [...inputs, ...generated].sort())
    const args = ['create', '--name', id, '--label', 'campus.npm-audit-run=' + id, '--network', 'bridge', '--read-only', '--user', '65532:65532',
      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32',
      '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--mount', `type=bind,source=${snapshot},target=/audit,readonly`, '--workdir', '/audit',
      '--env', 'npm_config_cache=/tmp/npm-cache', '--env', 'npm_config_userconfig=/audit/.audit-config/user.npmrc',
      '--env', 'npm_config_globalconfig=/audit/.audit-config/global.npmrc', '--env', 'npm_config_registry=https://registry.npmjs.org/',
      '--env', 'npm_config_strict_ssl=true', ...['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy'].flatMap(name => ['--env', name + '=']),
      '--entrypoint', 'node', profile.node_image, '/audit/audit-launcher.mjs']
    run('create', args, 60000)
    const info = JSON.parse(run('inspect', ['inspect', '--format', '{{json .}}', id]))
    assert.equal(info.Config.User, '65532:65532')
    assert.equal(info.Config.Labels['campus.npm-audit-run'], id)
    assert.equal(info.HostConfig.ReadonlyRootfs, true)
    assert.equal(info.HostConfig.Memory, 536870912); assert.equal(info.HostConfig.MemorySwap, 536870912)
    assert.equal(info.HostConfig.NanoCpus, 1e9); assert.equal(info.HostConfig.PidsLimit, 32)
    assert.deepEqual(info.HostConfig.CapDrop, ['ALL'])
    assert.ok(info.HostConfig.SecurityOpt.includes('no-new-privileges'))
    assert.equal(info.HostConfig.NetworkMode, 'bridge')
    const tmpfs = info.HostConfig.Tmpfs['/tmp'].split(',')
    assert.ok(tmpfs.includes('noexec') && tmpfs.includes('nosuid') && tmpfs.some(value => /^size=(64m|67108864)$/.test(value)))
    const mounts = info.Mounts.filter(row => row.Type === 'bind')
    assert.equal(mounts.length, 1); assert.equal(mounts[0].Destination, '/audit'); assert.equal(mounts[0].RW, false)
    assert.ok(info.Mounts.every(row => row.Type === 'bind' || row.Type === 'tmpfs' && row.Destination === '/tmp'))
    assert.ok(!info.Config.Env.some(value => /(?:TOKEN|PASSWORD|API_KEY)=/.test(value)))
    assert.ok(info.Config.Env.includes('npm_config_strict_ssl=true'))
    assert.ok(info.Config.Env.includes('npm_config_registry=https://registry.npmjs.org/'))
    assert.ok(!info.Config.Env.includes('NODE_TLS_REJECT_UNAUTHORIZED=0'))
    report.node_version = info.Config.Env.find(value => value.startsWith('NODE_VERSION='))?.slice('NODE_VERSION='.length)
    assert.match(report.node_version, /^22\./)
    report.limits = { readonly: true, uid: info.Config.User, memory: info.HostConfig.Memory, cpu: info.HostConfig.NanoCpus,
      pids: info.HostConfig.PidsLimit, metadata_mount_readonly: true, no_credentials: true }
    report.stage = await runStage({ name: 'original two npm audits', command: 'docker', args: ['start', '-a', id], timeoutMs: 90000 }, { signal: controller.signal })
    report.exit_code = report.stage.exitCode
    for (const row of report.sources) assert.equal(hash(readFileSync(resolve(sourceRoot, row.path))), row.sha256, 'Package input changed during audit')
    report.sources_unchanged = true
  } catch (error) { report.error = error.message; report.exit_code = 1; console.error(report.error) }
  finally {
    const probe = spawnSync('docker', ['inspect', '--format', '{{json .Config.Labels}}', id], { encoding: 'utf8', timeout: 10000 })
    if (probe.status === 0) {
      let owned = false
      try { owned = JSON.parse(probe.stdout)['campus.npm-audit-run'] === id } catch {}
      const cleanup = owned ? spawnSync('docker', ['rm', '-f', id], { encoding: 'utf8', timeout: 10000 }) : null
      report.cleanup = { owned, exit_code: cleanup?.status ?? null, ok: owned && cleanup.status === 0 }
    } else report.cleanup = { ok: /No such (container|object)/i.test(probe.stderr ?? '') }
    if (!report.cleanup.ok) report.exit_code = 1
    report.finished_at = new Date().toISOString()
    writeFileSync(resolve(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(resolve(base, 'results.json'), JSON.stringify(report, null, 2) + '\n')
    process.off('SIGINT', cancel); process.off('SIGTERM', cancel)
  }
  return report
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'No audit input, command, image or threshold overrides')
  process.exitCode = (await auditDependencies()).exit_code
}
