import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {loadAuditedDefaultOCR} from './audited-ocr-image.mjs'

const audited=process.argv[2]==='--audited-default';assert.equal(process.argv.length,audited?3:2)
const latest=audited?loadAuditedDefaultOCR():JSON.parse(readFileSync('output/ocr-source-runtime/latest.json'))
if(!audited)assert.equal(latest.exit_code,0);assert.match(latest.image_id,/^sha256:[a-f0-9]{64}$/)
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const id='campus-source-fault-'+randomBytes(6).toString('hex'),directory=resolve('output/ocr-source-faults',id)
const inputs=directory+'/inputs',empty=directory+'/empty-models';mkdirSync(inputs,{recursive:true});mkdirSync(empty)
for(const name of ['dev-01.png','dev-03.png'])copyFileSync('document-parser/testdata/ocr-v1/development-positive/'+name,inputs+'/'+name)
const test=resolve('document-parser/test_source_runtime_faults.py'),testHash=hash(test)
const report={run_id:id,image_id:latest.image_id,selection:latest.selection??{kind:'source-runtime-producer'},exit_code:1,test_sha256:testHash,
  scope:'Actual OOM/CPU timeout/disconnect/missing-model faults; not normal-resource performance',results:[]}
const names=[]
try{
  for(const mode of ['oom','timeout','cancel','missing_models']){
    const name=id+'-'+mode;names.push(name)
    const memory=mode==='oom'?'96m':'512m',cpus=mode==='timeout'?'0.05':'1',started=Date.now()
    const args=['run','--rm','--name',name,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL',
      '--security-opt','no-new-privileges','--memory',memory,'--memory-swap',memory,'--cpus',cpus,'--pids-limit','32',
      '--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${inputs},target=/inputs,readonly`,
      '--mount',`type=bind,source=${test},target=/tests/faults.py,readonly`,'--env','PYTHONPATH=/app:/opt/pdfium']
    if(mode==='missing_models')args.push('--mount',`type=bind,source=${empty},target=/opt/tessdata,readonly`)
    args.push('--entrypoint','python',latest.image_id,'-B','/tests/faults.py',mode)
    const r=spawnSync('docker',args,{encoding:'utf8',timeout:90000,maxBuffer:1<<20})
    writeFileSync(directory+'/'+mode+'.txt',(r.stdout??'')+(r.stderr??''))
    const row={mode,exit_code:r.status,expected_exit_code:mode==='missing_models'?1:0,memory,cpus,duration_ms:Date.now()-started}
    report.results.push(row);assert.equal(r.status,row.expected_exit_code,mode+' fault failed')
    const records=(r.stdout??'').trim().split('\n').filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)).filter(record=>record.mode===mode)
    assert.equal(records.length,1);row.actual=records[0]
    if(mode==='missing_models'){assert.equal(row.actual.startup_exit_code,1);assert.equal(row.actual.listening,false)}
    else assert.equal(row.actual.health_after,200)
  }
  assert.equal(hash(test),testHash);report.exit_code=0
}catch(error){report.error=error.message;process.exitCode=1}
finally{
  report.cleanup=[]
  for(const name of names){const r=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:10000});
    report.cleanup.push({name,ok:r.status===0||/No such (container|object)/.test(r.stderr??'')})}
  if(report.cleanup.some(row=>!row.ok)){report.exit_code=1;process.exitCode=1}
  writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
  writeFileSync('output/ocr-source-faults/latest.json',JSON.stringify({directory,exit_code:report.exit_code})+'\n')
  console.log(JSON.stringify({run_id:id,exit_code:report.exit_code,results:report.results}))
}
