import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{readFileSync,writeFileSync,mkdirSync}from'node:fs'
import{resolve}from'node:path'
import{randomBytes}from'node:crypto'
import Ajv2020 from'ajv/dist/2020.js'
import{sha256,microCER}from'./ocr-corpus.mjs'
import{scorePage,summarizeQuality}from'./ocr-quality.mjs'
await import('./check-ocr-v2.mjs')
const mode=process.argv[2];assert.ok(['fresh','regression'].includes(mode))
const frozen=JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/evaluation.json'))
for(const[path,sha]of Object.entries(frozen.files)){assert.ok(!path.split('/').includes('..'));assert.equal(sha256(readFileSync(path)),sha,'Frozen evaluator/input drift: '+path)}
const candidate=JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/candidate.json'))
const schema=JSON.parse(readFileSync('docs/contracts/ocr-draft/OCRResult.schema.json'))
assert.equal(schema.oneOf[0].properties.engine.const,'tesseract-5.5.4-fast-8741641')
// Only the new, exactly frozen engine marker is parameterized for this isolated
// candidate. Actual responses are never rewritten; every other shared rule stays.
schema.oneOf[0].properties.engine.const=candidate.engine
const valid=new Ajv2020({strict:true}).compile(schema)
const corpus=mode==='fresh'?'document-parser/testdata/ocr-v2':'document-parser/testdata/ocr-v1'
const manifest=JSON.parse(readFileSync(corpus+'/manifest.json')),samples=manifest.pages.filter(p=>p.split==='blind'||p.split==='development-negative');assert.equal(samples.length,60)
const id='campus-ocr-v2-'+randomBytes(6).toString('hex'),directory=resolve('output',id)
for(const sub of['inputs','responses'])mkdirSync(directory+'/'+sub,{recursive:true})
const proof={at:new Date().toISOString(),mode,scope:mode==='fresh'?'first independent v2 blind evaluation':'previously exposed v1 corpus regression, not a new blind claim',candidate_sha256:sha256(readFileSync('docs/contracts/ocr-quality/v2/candidate.json')),evaluation_sha256:sha256(readFileSync('docs/contracts/ocr-quality/v2/evaluation.json')),gold_visible_to_engine:false,engine_mount:'only five frozen candidate Python sources',resources:candidate.resources,rows:[],negatives:[],original_responses:[],invalid_responses:[],exit_code:1}
try{
 for(const[i,gold]of samples.entries()){
  const bytes=readFileSync(corpus+'/'+gold.file);assert.equal(sha256(bytes),gold.sha256);const input=directory+'/inputs/'+String(i+1).padStart(3,'0');writeFileSync(input,bytes)
  const started=Date.now(),r=spawnSync('docker',['run','--rm','--name',id,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${input},target=/inputs/source,readonly`,'--mount',`type=bind,source=${resolve('docs/contracts/ocr-quality/v2/engine')},target=/engine,readonly`,'--entrypoint','python',candidate.image_id,'-B','/engine/ocr_process.py','/inputs/source'],{encoding:'utf8',timeout:25000,maxBuffer:9*1048576})
  const raw=r.stdout??'',file='responses/'+String(i+1).padStart(3,'0')+'.json';writeFileSync(directory+'/'+file,raw);writeFileSync(directory+'/'+file+'.stderr.txt',r.stderr??'')
  proof.original_responses.push({id:gold.id,input_sha256:gold.sha256,file,sha256:sha256(raw),exit_code:r.status,elapsed_ms:Date.now()-started})
  let result,error
  try{result=JSON.parse(raw);assert.equal(valid(result),true,JSON.stringify(valid.errors));assert.equal(r.status,result.status==='failed'?1:0)}catch(e){error=e.message;proof.invalid_responses.push({id:gold.id,failure:error})}
  if(gold.split==='development-negative'){
   proof.negatives.push(error?{id:gold.id,invalid:true}:result.status==='failed'?{id:gold.id,reason:result.reason}:{id:gold.id,quality:result.quality})
  }else{
   try{assert.equal(error,undefined);assert.equal(result.status,'needs_review');proof.rows.push(scorePage(gold,result))}
   catch(e){proof.rows.push({id:gold.id,group:gold.group,language:gold.language,page:1,...microCER([{gold:gold.gold,actual:''}]),page_correct:false,quality:'recognition_failed',failure:e.message,boxes:gold.boxes.map(b=>({id:b.id,matched:false,iou:0,reason:'recognition_failed'}))})}
  }
  console.log(`OCR ${mode} ${i+1}/60: captured ${gold.id}; ${Date.now()-started}ms`)
 }
 proof.quality=summarizeQuality(proof.rows,proof.negatives)
 proof.recognition_failures=proof.rows.filter(r=>r.failure).length
 proof.exit_code=proof.quality.passed&&!proof.invalid_responses.length&&!proof.recognition_failures?0:1
}catch(e){proof.failure=e.message}finally{
 const r=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:30000});proof.cleanup=r.status===0||(r.stderr??'').includes('No such container');if(!proof.cleanup)proof.exit_code=1
 writeFileSync(directory+'/summary.json',JSON.stringify(proof,null,2)+'\n');writeFileSync('output/ocr-quality-v2-'+mode+'.json',JSON.stringify({directory,exit_code:proof.exit_code})+'\n')
}
console.log(JSON.stringify({directory,mode,exit_code:proof.exit_code,quality:proof.quality,recognition_failures:proof.recognition_failures,invalid_responses:proof.invalid_responses.length,failure:proof.failure}));process.exitCode=proof.exit_code
