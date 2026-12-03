import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve, dirname, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'

assert.equal(process.argv.length,2,'No alternate source SDK, model or runtime options')
const root=resolve('output/ocr-source-runtime'),id='campus-native-source-'+randomBytes(6).toString('hex')
const directory=resolve(root,'runs',id),tag=id+':candidate'
assert.ok(directory.startsWith(root+sep));mkdirSync(directory,{recursive:true})
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const profilePath='docs/contracts/ocr-v2/source-runtime.json',profile=JSON.parse(readFileSync(profilePath))
assert.equal(profile.status,'frozen-source-runtime-candidate');assert.equal(profile.runtime_activation,false)
const paths=[profilePath,'scripts/build-ocr-source-runtime.mjs',...['prepare_runtime.py','runtime_inside.py','SourceRuntime.Dockerfile'].map(n=>'scripts/ocr-sdk-build/'+n)]
const sources=paths.map(path=>({path,sha256:hash(path)}))
for(const path of paths){const target=resolve(directory,'source',path);assert.ok(target.startsWith(directory+sep));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target)}
const report={run_id:id,exit_code:1,scope:'Explicit source-built native payload only; no default OCR, paid model or complete B acceptance',sources,steps:[]}
const run=(label,args,timeout=180000,command='docker')=>{
  const r=spawnSync(command,args,{encoding:'utf8',timeout,maxBuffer:4<<20})
  writeFileSync(directory+'/'+label+'.txt',(r.stdout??'')+(r.stderr??''))
  report.steps.push({label,exit_code:r.status});assert.equal(r.status,0,label+' failed; see isolated runtime evidence')
  return r.stdout
}
try{
  run('prepare',['scripts/ocr-sdk-build/prepare_runtime.py'],30000,'python')
  run('build',['build','-t',tag,root+'/context'])
  report.image_id=run('image-id',['image','inspect','--format','{{.Id}}',tag]).trim()
  assert.match(report.image_id,/^sha256:[a-f0-9]{64}$/)
  const config=JSON.parse(run('image-config',['image','inspect','--format','{{json .Config}}',report.image_id]))
  assert.equal(config.User,'65532:65532');assert.deepEqual(config.Entrypoint,['python','-B','-I','/app/ocr_service.py'])
  run('create',['create','--name',id,'--network','none','--read-only','--user','65532:65532',
    '--cap-drop','ALL','--security-opt','no-new-privileges','--memory',String(profile.resources.memory_bytes),
    '--memory-swap',String(profile.resources.memory_bytes),'--cpus','1','--pids-limit','32',
    '--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--entrypoint','python',report.image_id,'-B','/tools/runtime_inside.py','verify'])
  const limits=JSON.parse(run('limits',['inspect','--format','{{json .HostConfig}}',id]))
  assert.equal(limits.NetworkMode,'none');assert.equal(limits.Memory,profile.resources.memory_bytes)
  assert.equal(limits.MemorySwap,profile.resources.memory_bytes);assert.equal(limits.NanoCpus,1e9)
  assert.equal(limits.PidsLimit,32);assert.equal(limits.ReadonlyRootfs,true);assert.equal(limits.Binds,null)
  report.actual_limits={network:limits.NetworkMode,memory:limits.Memory,cpus:limits.NanoCpus,pids:limits.PidsLimit,readonly:limits.ReadonlyRootfs}
  report.probe=JSON.parse(run('probe',['start','-a',id],30000))
  report.state=JSON.parse(run('state',['inspect','--format','{{json .State}}',id]))
  assert.equal(report.state.ExitCode,0);assert.equal(report.state.OOMKilled,false)
  assert.equal(report.probe.exit_code,0);assert.equal(report.probe.sdk_sha256,profile.sdk_library_sha256)
  assert.equal(report.probe.freetype_version,profile.font_version)
  for(const source of sources)assert.equal(hash(source.path),source.sha256)
  report.exit_code=0
}catch(error){report.error=error.name;process.exitCode=1}
finally{
  const p=spawnSync('docker',['container','inspect','--format','{{.Name}}',id],{encoding:'utf8',timeout:10000})
  if(p.status===0){assert.equal(p.stdout.trim(),'/'+id);const r=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:10000});report.container_cleanup=r.status===0}
  else report.container_cleanup=(p.stderr??'').includes('No such')
  if(!report.container_cleanup){report.exit_code=1;process.exitCode=1}
  if(report.exit_code!==0)spawnSync('docker',['image','rm',tag],{encoding:'utf8',timeout:10000})
  writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
  writeFileSync(root+'/latest.json',JSON.stringify({directory,image_id:report.image_id,exit_code:report.exit_code})+'\n')
  console.log(JSON.stringify({run_id:id,image_id:report.image_id,exit_code:report.exit_code}))
}
