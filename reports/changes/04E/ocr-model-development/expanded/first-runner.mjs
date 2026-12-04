import assert from 'node:assert/strict'
import{readFileSync,writeFileSync,mkdirSync}from'node:fs'
import{spawnSync}from'node:child_process'
import{createHash,randomBytes}from'node:crypto'
import{resolve}from'node:path'
import{scorePage}from'../../scripts/ocr-quality.mjs'
import{microCER}from'../../scripts/ocr-corpus.mjs'
const root=resolve('output/ocr-development-expanded'),plan=JSON.parse(readFileSync(root+'/comparison-plan.json')),candidate=process.argv[2]
assert.ok(['baseline','script','scaled'].includes(candidate));const config=plan.candidates[candidate]
const hash=b=>createHash('sha256').update(b).digest('hex'),lock=JSON.parse(readFileSync(root+'/input-lock.json'))
assert.equal(hash(readFileSync(root+'/input-lock.json')),plan.input_lock_sha256)
for(const[name,sha]of Object.entries(lock))assert.equal(hash(readFileSync(root+'/'+name)),sha)
for(const[name,sha]of Object.entries(config.files))assert.equal(hash(readFileSync(config.directory+'/'+name)),sha)
for(const[name,sha]of Object.entries(plan.models))assert.equal(hash(readFileSync('output/ocr-fast-layout-development/'+name)),sha)
const manifest=JSON.parse(readFileSync(root+'/manifest.json')),directory=root+'/results/'+candidate
mkdirSync(directory+'/responses',{recursive:true});mkdirSync(directory+'/inputs',{recursive:true})
const container='campus-expanded-dev-'+randomBytes(6).toString('hex'),proof={at:new Date().toISOString(),candidate,plan_sha256:hash(readFileSync(root+'/comparison-plan.json')),scope:plan.scope,rows:[],exit_code:1}
try{
 for(const[i,gold]of manifest.pages.entries()){
  const input=directory+'/inputs/'+String(i+1).padStart(3,'0');writeFileSync(input,readFileSync(root+'/'+gold.file));const started=Date.now()
  const r=spawnSync('docker',['run','--rm','--name',container,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${input},target=/inputs/source,readonly`,'--mount',`type=bind,source=${resolve(config.directory)},target=/engine,readonly`,...Object.keys(plan.models).flatMap(name=>['--mount',`type=bind,source=${resolve('output/ocr-fast-layout-development/'+name)},target=/opt/tessdata/${name},readonly`]),'--entrypoint','python',plan.image_id,'-B','/engine/ocr_process.py','/inputs/source'],{encoding:'utf8',timeout:25000,maxBuffer:9*1048576})
  writeFileSync(directory+`/responses/${i+1}.json`,r.stdout??'');writeFileSync(directory+`/responses/${i+1}.stderr.txt`,r.stderr??'')
  const common={id:gold.id,language:gold.language,elapsed_ms:Date.now()-started,exit_code:r.status,raw_sha256:hash(r.stdout??'')}
  try{
   const result=JSON.parse(r.stdout);assert.equal(r.status,0);assert.equal(result.engine,config.engine);proof.rows.push({...scorePage(gold,result),...common})
  }catch(e){proof.rows.push({...common,...microCER([{gold:gold.gold,actual:''}]),failure:e.message,boxes:gold.boxes.map(b=>({id:b.id,matched:false,reason:'recognition_failed'}))})}
  console.log(JSON.stringify({...common,errors:proof.rows.at(-1).errors,denominator:proof.rows.at(-1).denominator,failure:proof.rows.at(-1).failure}))
 }
 proof.groups=Object.fromEntries(['zh','en'].map(language=>{const rows=proof.rows.filter(r=>r.language===language),errors=rows.reduce((n,r)=>n+r.errors,0),denominator=rows.reduce((n,r)=>n+r.denominator,0);return[language,{pages:rows.length,errors,denominator,cer:errors/denominator}]}))
 proof.bbox={matched:proof.rows.flatMap(r=>r.boxes).filter(b=>b.matched).length,total:40};proof.recognition_failures=proof.rows.filter(r=>r.failure).length;proof.exit_code=0
}catch(e){proof.failure=e.message}finally{const r=spawnSync('docker',['rm','-f',container],{encoding:'utf8',timeout:30000});proof.cleanup=r.status===0||(r.stderr??'').includes('No such container');if(!proof.cleanup)proof.exit_code=1;writeFileSync(directory+'/summary.json',JSON.stringify(proof,null,2)+'\n')}
console.log(JSON.stringify({candidate,exit_code:proof.exit_code,groups:proof.groups,bbox:proof.bbox,recognition_failures:proof.recognition_failures,cleanup:proof.cleanup}));process.exitCode=proof.exit_code
