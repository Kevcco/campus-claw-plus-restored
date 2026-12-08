import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {createHash,randomBytes} from 'node:crypto'

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const local = spawnSync('go', ['version'], { encoding: 'utf8' })
const toolchain = JSON.parse(readFileSync('scripts/toolchain.json', 'utf8'))
if (!local.error && local.status === 0 && local.stdout.includes('go'+toolchain.goVersion+' ')) {
  mkdirSync('output', { recursive: true })
  for (const args of [['vet', './...'], ['test', '-shuffle=on', './...'],
    ['build', '-trimpath', '-buildvcs=false', '-o', resolve('output/check-server' + (process.platform === 'win32' ? '.exe' : '')), './cmd/server']]) {
    run('go', args, { cwd: resolve('backend') })
  }
} else {
  const { goImage } = toolchain
  const disposableOutput = resolve('backend/output')
  const outputMount = []
  let snapshotAllowed = true
  if (existsSync(disposableOutput) && lstatSync(disposableOutput).isDirectory()) {
    const ignored = spawnSync('git', ['check-ignore', '-q', '--', 'backend/output/'])
    const sources = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard',
      '--', 'backend/output/'], { encoding: 'utf8' })
    // Go's recursive package discovery sees old generated probe packages.
    // Mask only the ignored directory, and preserve any registered source.
    if (ignored.status === 0 && sources.status === 0 && sources.stdout.length === 0) {
      outputMount.push('--tmpfs', '/src/output:ro,noexec,nosuid,nodev,size=1m')
    } else snapshotAllowed = false
  }
  if (process.platform==='win32' && snapshotAllowed) {
    // Copy only enumerated source files into a disposable Docker volume. This
    // uses the already pinned Go image directly, and avoids Docker build-context
    // transformations and repeated Go source reads on a Windows bind mount.
    const name='campus-backend-check-'+randomBytes(6).toString('hex'),folder=resolve('output/backend-check',name)
    const sourceVolume=name+'-source'
    mkdirSync(folder,{recursive:true})
    const list=spawnSync('git',['ls-files','-z','--cached','--others','--exclude-standard','--','backend/'],{encoding:'utf8'})
    if(list.status!==0)throw Error('Cannot enumerate backend source')
    const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
    const paths=[...new Set(list.stdout.split('\0').filter(path=>path&&existsSync(path)&&lstatSync(path).isFile()))].sort()
    if(!paths.length||paths.some(path=>/[\r\n\\]/.test(path)))throw Error('Invalid source manifest')
    const before=paths.map(path=>({path,sha256:hash(path)}))
    const relativePath=path=>path.slice('backend/'.length)
    writeFileSync(resolve(folder,'source.sha256'),before.map(row=>row.sha256+'  '+relativePath(row.path)).join('\n')+'\n')
    writeFileSync(resolve(folder,'source.list'),paths.map(relativePath).join('\0')+'\0')
    let code=1,volumeCreated=false
    try {
      const created=spawnSync('docker',['volume','create','--label','campus.backend.check='+name,sourceVolume],{stdio:'inherit',timeout:10000})
      if(created.error)throw created.error
      if(created.status!==0)throw Error('Backend source volume creation failed')
      volumeCreated=true
      const prepare=spawnSync('docker',['run','--rm','--name',name+'-prepare','--label','campus.backend.check='+name,'--network','none','--read-only',
        '--mount','type=bind,source='+resolve('backend')+',target=/source,readonly',
        '--mount','type=bind,source='+folder+',target=/input,readonly',
        '--mount','type=volume,source='+sourceVolume+',target=/src,volume-nocopy','-w','/source',goImage,'sh','-ec',
        'xargs -0 -r cp --parents --target-directory=/src -- < /input/source.list && cd /src && sha256sum --quiet -c /input/source.sha256'],
        {stdio:'inherit',timeout:60000})
      if(prepare.error)throw prepare.error
      if(prepare.status!==0)throw Error('Backend immutable source preparation failed')
      const child=spawnSync('docker',['run','--rm','--name',name,'--label','campus.backend.check='+name,'--network','none','--read-only','--tmpfs','/tmp:rw,exec,nosuid,size=512m',
        '--mount','type=bind,source='+resolve(folder,'source.sha256')+',target=/input/source.sha256,readonly',
        '--mount','type=volume,source='+sourceVolume+',target=/src,readonly,volume-nocopy',
        '-e','GOTOOLCHAIN=local','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',goImage,'sh','-c',
        'sha256sum --quiet -c /input/source.sha256 && if (printf x >> /src/go.mod) 2>/dev/null; then exit 81; fi; sha256sum --quiet -c /input/source.sha256 && go vet ./... && go test -shuffle=on ./... && CGO_ENABLED=0 go build -trimpath -buildvcs=false -o /tmp/server ./cmd/server'],{stdio:'inherit'})
      code=child.status??1
      if(before.some(row=>hash(row.path)!==row.sha256))throw Error('Backend source changed while checking')
    } catch(error) { code=1;throw error } finally {
      for(const container of [name+'-prepare',name]) {
        const removed=spawnSync('docker',['rm','-f',container],{encoding:'utf8',timeout:10000})
        if(removed.status!==0&&!removed.stderr?.includes('No such container'))code=1
      }
      if(volumeCreated&&spawnSync('docker',['volume','rm',sourceVolume],{stdio:'inherit',timeout:15000}).status!==0)code=1
      writeFileSync(resolve(folder,'result.json'),JSON.stringify({exit_code:code,source_files:before.length,source_unchanged:before.every(row=>hash(row.path)===row.sha256),read_only_snapshot_verified:code===0,all_original_commands_retained:true},null,2)+'\n')
    }
    process.exit(code)
  }
  run('docker', ['run', '--rm', '--network', 'none',
    '-e', 'GOTOOLCHAIN=local', '-v', resolve('backend') + ':/src:ro',
    ...outputMount,
    '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '-w', '/src', goImage,
    'sh', '-c', 'go vet ./... && go test -shuffle=on ./... && CGO_ENABLED=0 go build -trimpath -buildvcs=false -o /tmp/server ./cmd/server'])
}
