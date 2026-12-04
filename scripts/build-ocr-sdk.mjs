import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs'
import { resolve, sep, dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { runStage } from './gate-runner.mjs'

assert.ok(process.argv.length===2||(process.argv.length===3&&process.argv[2]==='--font-only'),'No build overrides')
const fontOnly=process.argv[2]==='--font-only'
const profile = JSON.parse(readFileSync('docs/contracts/ocr-v2/sdk-source-build.json'))
assert.equal(profile.status,'frozen-isolated-sdk-builder');assert.equal(profile.runtime_activation,false)
const id='campus-sdk-'+randomBytes(6).toString('hex'),tag=id+':compiler',root=resolve('output/ocr-sdk-build')
const directory=resolve(root,'runs',id),resultDir=resolve(directory,'result')
assert.ok(directory.startsWith(root+sep));mkdirSync(resultDir,{recursive:true})
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const paths=['docs/contracts/ocr-v2/sdk-source-build.json','scripts/build-ocr-sdk.mjs',...['build.py','common.py','font.py','prepare.py','Builder.Dockerfile'].map(n=>'scripts/ocr-sdk-build/'+n)]
const sources=paths.map(path=>({path,sha256:hash(path)}))
for (const path of paths) {const target=resolve(directory,'source',path);assert.ok(target.startsWith(directory+sep));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target)}
const report={run_id:id,time:new Date().toISOString(),exit_code:1,scope:fontOnly?'isolated FreeType only; no SDK artifact or runtime acceptance':'isolated source SDK build only, not default OCR or complete native safety',font_only:fontOnly,sources,resources:profile.resources,steps:[]}
const controller=new AbortController(),cancel=()=>controller.abort()
process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
const record=()=>writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
record();writeFileSync(root+'/current-run.json',JSON.stringify({run_id:id,tag,pid:process.pid,report:directory+'/results.json'},null,2)+'\n')
function run(label,command,args,timeout=180000){const r=spawnSync(command,args,{encoding:'utf8',timeout,maxBuffer:4<<20});writeFileSync(directory+'/'+label+'.txt',(r.stdout??'')+(r.stderr??''));report.steps.push({label,exit_code:r.status});assert.equal(r.status,0,label+' failed; see isolated build evidence');return r.stdout}
try{
  run('prepare','python',['scripts/ocr-sdk-build/prepare.py'])
  run('compiler-image','docker',['build','-t',tag,resolve(root,'context')])
  report.image_id=run('compiler-image-id','docker',['image','inspect','--format','{{.Id}}',tag]).trim()
  assert.match(report.image_id,/^sha256:[a-f0-9]{64}$/)
  run('create','docker',['create','--name',id,'--network','none','--memory',String(profile.resources.memory_bytes),
    '--memory-swap',String(profile.resources.memory_bytes),'--cpus',String(profile.resources.cpus),
    '--pids-limit',String(profile.resources.pids),'--cap-drop','ALL','--security-opt','no-new-privileges',report.image_id,...(fontOnly?['--font-only']:[])])
  const runtime=JSON.parse(run('inspect-created','docker',['inspect','--format','{{json .HostConfig}}',id]))
  assert.equal(runtime.NetworkMode,'none');assert.equal(runtime.Memory,profile.resources.memory_bytes)
  assert.equal(runtime.MemorySwap,profile.resources.memory_bytes);assert.equal(runtime.NanoCpus,1e9)
  assert.deepEqual(runtime.Binds,null);report.actual_limits={network:runtime.NetworkMode,memory:runtime.Memory,cpus:runtime.NanoCpus,pids:runtime.PidsLimit}
  report.stage=await runStage({name:'SDK compile',command:'docker',args:['start','-a',id],timeoutMs:profile.resources.deadline_ms},{signal:controller.signal})
  report.state=JSON.parse(run('inspect-result','docker',['inspect','--format','{{json .State}}',id]))
  assert.equal(report.stage.exitCode,0,'SDK compilation failed or timed out')
  assert.equal(report.state.ExitCode,0);assert.equal(report.state.OOMKilled,false)
  run('copy-result','docker',['cp',id+':/result/.',resultDir])
  const outputs=fontOnly?profile.freetype_override.font_only_outputs:profile.outputs
  assert.deepEqual(readdirSync(resultDir).sort(),[...outputs].sort())
  report.result=JSON.parse(readFileSync(resultDir+(fontOnly?'/font-result.json':'/build-result.json')))
  assert.equal(report.result.exit_code,0)
  if(!fontOnly)assert.equal(report.result.profile_sha256,sources[0].sha256)
  assert.equal(report.result.library_sha256,hash(resultDir+(fontOnly?'/libfreetype.so.6':'/libpdfium.so')))
  assert.ok(sources.every(s=>hash(s.path)===s.sha256),'Build sources changed during compilation')
  report.artifacts=outputs.map(name=>({name,sha256:hash(resultDir+'/'+name)}));report.exit_code=0
}catch(e){report.error=e.message;console.error(e.message)}finally{
  report.cleanup=[]
  for(const args of [['rm','-f',id],['image','rm',tag]]){const r=spawnSync('docker',args,{encoding:'utf8',timeout:30000});const ok=r.status===0||(r.stderr??'').includes('No such');report.cleanup.push({resource:args.at(-1),ok});if(!ok)report.exit_code=1}
  process.off('SIGINT',cancel);process.off('SIGTERM',cancel);report.finished_at=new Date().toISOString();record()
}
process.exitCode=report.exit_code
