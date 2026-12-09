import {secureOcrSqlite} from './image-security-20261209.mjs'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,lstatSync,readdirSync,existsSync,realpathSync,mkdirSync,chmodSync} from 'node:fs'
import {resolve,relative,sep,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {acquireLock} from './gate-runner.mjs'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const json = path => JSON.parse(readFileSync(path))

export function preparationUser(platform=process.platform,uid=process.getuid?.(),gid=process.getgid?.()) {
  // A Linux bind mount retains numeric ownership. Let the non-root caller
  // own extracted inputs so it can apply the verified Dockerfile update.
  if(platform==='linux' && uid!==0){
    assert.ok(Number.isSafeInteger(uid) && uid>0,'Invalid preparation UID')
    assert.ok(Number.isSafeInteger(gid) && gid>=0,'Invalid preparation GID')
    return `${uid}:${gid}`
  }
  return '65532:65532'
}

export function validateContextTree(directory, members) {
  const base=resolve(directory), found=[]
  const walk=path=>{
    const info=lstatSync(path)
    assert.equal(info.isSymbolicLink(),false,'OCR context cannot contain links')
    if(info.isDirectory()) {
      for(const name of readdirSync(path))walk(resolve(path,name))
    }else{
      assert.equal(info.isFile(),true,'OCR context must contain ordinary files only')
      const name=relative(base,path).split(sep).join('/')
      assert.ok(Object.hasOwn(members,name),'Unexpected OCR context member')
      const expected=members[name]
      assert.equal(info.size,expected.bytes,'OCR context member size drift')
      assert.equal(sha(readFileSync(path)),expected.sha256,'OCR context member hash drift')
      found.push(name)
    }
  }
  assert.equal(lstatSync(base).isDirectory(),true,'OCR context directory missing')
  walk(base)
  assert.deepEqual(found.sort(),Object.keys(members).sort(),'OCR context member missing')
  return found.length
}

export function loadRuntimeInputContract() {
  const profile=json('docs/contracts/ocr-v2/runtime-bundle.json')
  const activation=json('docs/contracts/ocr-runtime-activation.json')
  assert.equal(profile.status,'owner-frozen-preparation')
  assert.equal(profile.runtime_activation,false,'Build snapshot is immutable; runtime binding is separate')
  assert.equal(profile.member_count,109)
  assert.equal(Object.keys(profile.members).length,109)
  assert.equal(profile.runtime_profile_sha256,sha(readFileSync(profile.runtime_profile)))
  const code=json(profile.runtime_profile).code_files
  for(const [name,digest] of Object.entries(code))assert.equal(sha(readFileSync('document-parser/'+name)),digest,'Current OCR code differs from frozen public inputs')
  const path='document-parser/runtime/source-runtime-context.zip'
  assert.equal(activation.service.public_input_archive,path)
  assert.equal(activation.service.input_contract,'docs/contracts/ocr-v2/runtime-bundle.json')
  const archive=readFileSync(path)
  assert.equal(archive.length,profile.archive_bytes)
  assert.equal(sha(archive),profile.archive_sha256,'OCR public input archive drift')
  const baseContext='output/ocr-default-runtime/production/context-'+profile.archive_sha256.slice(0,12)
  assert.equal(activation.service.build_context,baseContext)
  const security=json('docs/contracts/ocr-v2/openssl-security-20261201.json')
  assert.equal(security.runtime_contract_sha256,sha(readFileSync('docs/contracts/ocr-v2/runtime-bundle.json')))
  assert.equal(security.base_context,baseContext);assert.equal(security.version,'3.5.9-r2');assert.equal(security.unchanged_members,108)
  assert.equal(security.context,baseContext+'-openssl-20261201-v2')
  const before=readFileSync('scripts/ocr-sdk-build/SourceRuntime.Dockerfile')
  assert.equal(sha(before),profile.members.Dockerfile.sha256);assert.equal(sha(before),security.source_before_sha256)
  const line='RUN --network=none python -B /tools/runtime_inside.py install\n'
  assert.equal(before.toString().split(line).length,2)
  let secured=Buffer.from(before.toString().replace(line,line+'RUN apk add --no-cache libcrypto3=3.5.9-r2 libssl3=3.5.9-r2\n'))
  assert.equal(sha(secured),security.source_after_sha256);assert.equal(secured.length,security.source_after_bytes)
  const system=json('docs/contracts/ocr-v2/system-security-20261202.json')
  assert.equal(system.previous_source_sha256,sha(secured));assert.equal(system.unchanged_members,108)
  assert.equal(system.packages,'libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32')
  secured=Buffer.from(secured.toString().replace('libcrypto3=3.5.9-r2 libssl3=3.5.9-r2',system.packages))
  assert.equal(sha(secured),system.source_sha256);assert.equal(secured.length,system.source_bytes)
  secured=secureOcrSqlite(secured)
  const originalMembers=structuredClone(profile.members)
  profile.total_expanded_bytes+=secured.length-profile.members.Dockerfile.bytes
  profile.members.Dockerfile={bytes:secured.length,sha256:sha(secured)}
  return {profile,context:baseContext+'-sqlite-20261209',archive:path,baseContext,originalMembers,secured}

}

export function prepareRuntimeContext({checkOnly=false}={}) {
  const {profile,context,archive,originalMembers,secured}=loadRuntimeInputContract(),workspace=realpathSync('.')
  const directory=resolve(context),parent=dirname(directory),output=resolve('output')
  assert.ok(directory.startsWith(output+sep) && parent.startsWith(output+sep))
  mkdirSync('output/verification',{recursive:true})
  const release=acquireLock(resolve('output/verification/ocr-runtime-context.lock'))
  try {
    if(!existsSync(directory)) {
      assert.equal(checkOnly,false,'Run npm run setup:ocr-runtime before building the default OCR service')
      mkdirSync(parent,{recursive:true})
      let current=parent
      while(current!==workspace){assert.equal(lstatSync(current).isSymbolicLink(),false,'OCR output parent cannot be a link');const next=dirname(current);assert.notEqual(next,current);current=next}
      // Public build inputs only, in this narrowly mounted owner-created parent.
      const user=preparationUser()
      chmodSync(parent,0o777)
      const mounts=[
        ['scripts/ocr-sdk-build/restore_runtime_bundle.py','/workspace/scripts/ocr-sdk-build/restore_runtime_bundle.py'],
        ['docs/contracts/ocr-v2/runtime-bundle.json','/workspace/docs/contracts/ocr-v2/runtime-bundle.json'],
        ['docs/contracts/ocr-v2/source-runtime.json','/workspace/docs/contracts/ocr-v2/source-runtime.json'],
        [archive,'/input/source-runtime-context.zip'],
      ].flatMap(([host,target])=>['--mount',`type=bind,source=${resolve(host)},target=${target},readonly`])
      const {documentPythonImage:image}=json('scripts/toolchain.json')
      const name='campus-ocr-prepare-'+randomBytes(6).toString('hex')
      const evidence=resolve('output/ocr-default-runtime/preparation',name)
      mkdirSync(evidence,{recursive:true})
      const report={exit_code:1,image,context,archive_sha256:profile.archive_sha256,steps:[],cleanup:false}
      const run=(label,args,timeout=10000)=>{
        const result=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:1<<20})
        writeFileSync(evidence+'/'+label+'.txt',(result.stdout??'')+(result.stderr??''))
        report.steps.push({label,exit_code:result.status})
        assert.equal(result.status,0,'Public OCR input preparation failed; inspect '+evidence)
        return result.stdout.trim()
      }
      let created=false
      try {
      const cid=run('create',['create','--name',name,'--label','campus.ocr.prepare='+name,'--network','none','--read-only','--user',user,
        '--cap-drop','ALL','--security-opt','no-new-privileges','--memory','256m','--memory-swap','256m','--cpus','1','--pids-limit','32',
        ...mounts,'--mount',`type=bind,source=${parent},target=/workspace/output/ocr-default-runtime/production`,
        '--entrypoint','python',image,'-B','-I','/workspace/scripts/ocr-sdk-build/restore_runtime_bundle.py',
        '--archive','/input/source-runtime-context.zip','--directory','/workspace/'+context])
      created=true
      assert.match(cid,/^[a-f0-9]{64}$/)
      const actual=JSON.parse(run('inspect',['inspect',cid]))[0]
      assert.equal(actual.Config.Labels['campus.ocr.prepare'],name)
      assert.equal(actual.Config.User,user)
      const h=actual.HostConfig
      assert.equal(h.NetworkMode,'none');assert.equal(h.ReadonlyRootfs,true)
      assert.equal(h.Memory,268435456);assert.equal(h.MemorySwap,268435456)
      assert.equal(h.NanoCpus,1e9);assert.equal(h.PidsLimit,32)
      assert.deepEqual(h.CapDrop,['ALL'])
      assert.ok(h.SecurityOpt.some(v=>v==='no-new-privileges'||v==='no-new-privileges:true'))
      assert.equal(actual.Config.Env.some(v=>/^(?:MYSQL_|AUTH_|DOCUMENT_|MODEL_|CHAT_|EMBEDDING_|OPENAI_)/i.test(v)),false)
      assert.equal(actual.Mounts.length,5)
      assert.deepEqual(actual.Mounts.filter(m=>!m.RW).map(m=>m.Destination).sort(),[
        '/input/source-runtime-context.zip','/workspace/docs/contracts/ocr-v2/runtime-bundle.json',
        '/workspace/docs/contracts/ocr-v2/source-runtime.json','/workspace/scripts/ocr-sdk-build/restore_runtime_bundle.py'].sort())
      assert.deepEqual(actual.Mounts.filter(m=>m.RW).map(m=>m.Destination),['/workspace/output/ocr-default-runtime/production'])
      report.actual={user:actual.Config.User,network:h.NetworkMode,memory:h.Memory,cpus:h.NanoCpus,pids:h.PidsLimit,
        readonly:h.ReadonlyRootfs,mounts:actual.Mounts.map(m=>({type:m.Type,target:m.Destination,readonly:!m.RW}))}
      report.restore=JSON.parse(run('restore',['start','-a',cid],30000))
      assert.equal(report.restore.exit_code,0);assert.equal(report.restore.member_count,109)
      report.exit_code=0
      } finally {
        if(created){const result=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:10000});report.cleanup=result.status===0}
        if(!report.cleanup)report.exit_code=1
        writeFileSync(evidence+'/results.json',JSON.stringify(report,null,2)+'\n')
        assert.equal(report.exit_code,0,'OCR preparation failed or owned container cleanup incomplete')
      }
    }
    if(!checkOnly && sha(readFileSync(directory+'/Dockerfile'))===originalMembers.Dockerfile.sha256){
      assert.equal(validateContextTree(directory,originalMembers),109)
      writeFileSync(directory+'/Dockerfile',secured)
    }
    assert.equal(validateContextTree(directory,profile.members),109)
    return {context,files:109,archive_sha256:profile.archive_sha256,runtime_profile_sha256:profile.runtime_profile_sha256}
  } finally {release()}
}
