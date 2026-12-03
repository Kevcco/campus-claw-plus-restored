// Regress the two existing frozen corpora against image-owned selected code.
// These datasets were already exposed; this is not a new blind evaluation.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import Ajv2020 from 'ajv/dist/2020.js'
import { sha256, microCER } from './ocr-corpus.mjs'
import { scorePage, summarizeQuality } from './ocr-quality.mjs'
import {prepareRuntimeContext} from './ocr-runtime-context.mjs'
await import('./check-ocr-v2.mjs')
const mode=process.argv[2],auditedDefault=process.argv[3]==='--audited-default';assert.equal(process.argv.length,auditedDefault?4:3);assert.ok(['v2','v1'].includes(mode))
const frozen=JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/evaluation.json'))
for(const [path,sha] of Object.entries(frozen.files))assert.equal(sha256(readFileSync(path)),sha,'Frozen scorer or input drift: '+path)
const sourceProfile='docs/contracts/ocr-v2/source-runtime.json'
let latest,selection
if(auditedDefault){
 const {context}=prepareRuntimeContext({checkOnly:true}),path='output/application-image-verify/results.json',raw=readFileSync(path),audit=JSON.parse(raw)
 assert.equal(audit.exit_code,0)
 const image=audit.summaries.find(s=>s.service==='document-ocr')
 assert.ok(image);assert.equal(image.HIGH,0);assert.equal(image.CRITICAL,0)
 assert.equal(image.dockerfile_sha256,sha256(readFileSync(context+'/Dockerfile')))
 assert.equal(audit.results.find(s=>s.label==='verify exact OCR SDK code and native payload')?.exit_code,0)
 latest={image_id:image.image_id}
 selection={kind:'audited-default',report:path,report_sha256:sha256(raw),input_archive_sha256:JSON.parse(readFileSync('docs/contracts/ocr-v2/runtime-bundle.json')).archive_sha256}
}else{
 latest=JSON.parse(readFileSync('output/ocr-source-runtime/latest.json'))
 assert.equal(latest.exit_code,0)
 const producer=JSON.parse(readFileSync(latest.directory+'/results.json'))
 assert.equal(producer.image_id,latest.image_id);assert.equal(producer.exit_code,0)
 assert.equal(sha256(readFileSync(sourceProfile)),producer.sources.find(s=>s.path===sourceProfile).sha256)
 selection={kind:'source-runtime-producer',directory:latest.directory}
}
assert.match(latest.image_id,/^sha256:[a-f0-9]{64}$/)
const candidate=JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/candidate.json'))
const schema=JSON.parse(readFileSync('docs/contracts/ocr-draft/OCRResult.schema.json'))
assert.equal(schema.oneOf[0].properties.engine.const,'tesseract-5.5.4-fast-8741641')
schema.oneOf[0].properties.engine.const=candidate.engine
const valid=new Ajv2020({strict:true}).compile(schema)
const corpus='document-parser/testdata/ocr-'+mode,manifest=JSON.parse(readFileSync(corpus+'/manifest.json'))
const samples=manifest.pages.filter(p=>p.split==='blind'||p.split==='development-negative');assert.equal(samples.length,60)
const id='campus-source-quality-'+mode+'-'+randomBytes(6).toString('hex'),directory=resolve('output',id)
for(const sub of ['inputs','responses'])mkdirSync(directory+'/'+sub,{recursive:true})
const proof={at:new Date().toISOString(),mode,scope:'Source-runtime regression of previously frozen/exposed corpus; not a new blind claim',
  image_id:latest.image_id,selection,source_profile_sha256:sha256(readFileSync(sourceProfile)),
  driver_sha256:sha256(readFileSync('scripts/benchmark-ocr-source-runtime.mjs')),
  candidate_sha256:sha256(readFileSync('docs/contracts/ocr-quality/v2/candidate.json')),
  evaluation_sha256:sha256(readFileSync('docs/contracts/ocr-quality/v2/evaluation.json')),
  gold_visible_to_engine:false,engine_mount:'none; all five selected sources execute from actual image',resources:candidate.resources,
  rows:[],negatives:[],original_responses:[],invalid_responses:[],exit_code:1}
try{
  for(const [i,gold] of samples.entries()){
    const bytes=readFileSync(corpus+'/'+gold.file);assert.equal(sha256(bytes),gold.sha256)
    const input=directory+'/inputs/'+String(i+1).padStart(3,'0');writeFileSync(input,bytes)
    const started=Date.now(),r=spawnSync('docker',['run','--rm','--name',id,'--network','none','--read-only','--user','65532:65532',
      '--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','32',
      '--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${input},target=/inputs/source,readonly`,
      '--entrypoint','python',latest.image_id,'-B','/app/ocr_v2/ocr_process.py','/inputs/source'],
      {encoding:'utf8',timeout:25000,maxBuffer:9*1048576})
    const raw=r.stdout??'',file='responses/'+String(i+1).padStart(3,'0')+'.json'
    writeFileSync(directory+'/'+file,raw);writeFileSync(directory+'/'+file+'.stderr.txt',r.stderr??'')
    proof.original_responses.push({id:gold.id,input_sha256:gold.sha256,file,sha256:sha256(raw),exit_code:r.status,elapsed_ms:Date.now()-started})
    let result,error
    try{result=JSON.parse(raw);assert.equal(valid(result),true,JSON.stringify(valid.errors));assert.equal(r.status,result.status==='failed'?1:0)}
    catch(e){error=e.message;proof.invalid_responses.push({id:gold.id,failure:error})}
    if(gold.split==='development-negative'){
      proof.negatives.push(error?{id:gold.id,invalid:true}:result.status==='failed'?{id:gold.id,reason:result.reason}:{id:gold.id,quality:result.quality})
    }else{
      try{assert.equal(error,undefined);assert.equal(result.status,'needs_review');proof.rows.push(scorePage(gold,result))}
      catch(e){proof.rows.push({id:gold.id,group:gold.group,language:gold.language,page:1,...microCER([{gold:gold.gold,actual:''}]),
        page_correct:false,quality:'recognition_failed',failure:e.message,boxes:gold.boxes.map(b=>({id:b.id,matched:false,iou:0,reason:'recognition_failed'}))})}
    }
    console.log('Source OCR '+mode+' '+(i+1)+'/60: captured '+gold.id+'; '+(Date.now()-started)+'ms')
  }
  proof.quality=summarizeQuality(proof.rows,proof.negatives)
  proof.recognition_failures=proof.rows.filter(row=>row.failure).length
  proof.exit_code=proof.quality.passed&&!proof.invalid_responses.length&&!proof.recognition_failures?0:1
  assert.equal(sha256(readFileSync('scripts/benchmark-ocr-source-runtime.mjs')),proof.driver_sha256)
}catch(error){proof.failure=error.message}
finally{
  const r=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:30000})
  proof.cleanup=r.status===0||/No such (container|object)/.test(r.stderr??'');if(!proof.cleanup)proof.exit_code=1
  writeFileSync(directory+'/summary.json',JSON.stringify(proof,null,2)+'\n')
  writeFileSync('output/ocr-source-quality-'+mode+'.json',JSON.stringify({directory,exit_code:proof.exit_code})+'\n')
}
console.log(JSON.stringify({directory,exit_code:proof.exit_code,quality:proof.quality,recognition_failures:proof.recognition_failures,invalid_responses:proof.invalid_responses.length}))
process.exitCode=proof.exit_code
