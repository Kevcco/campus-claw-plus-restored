import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {runStage,acquireLock} from './gate-runner.mjs'
import {runtimeSource} from './runtime-source.mjs'
import {ProjectBudget} from './model-budget-project.mjs'
import {retainedImageTags} from './service-batches.mjs'
import {cleanupImageTags} from './retained-image-cleanup.mjs'
import {continuationContractPath,formalPreparationRoot,formalSHA,loadCorpusContinuation} from './semantic-formal-preparation.mjs'
const plan=loadCorpusContinuation();assert.deepEqual(process.argv.slice(2),[])
mkdirSync(formalPreparationRoot,{recursive:true,mode:0o700});const release=acquireLock(formalPreparationRoot+'/run.lock'),started=Date.now()
const r={time:new Date(started).toISOString(),exit_code:1,scope:'zero provider-call corpus-only recreation; reuse completed100 keyword queries without replay; not vector/hybrid quality/performance',stages:[]}
const budget=new ProjectBudget(),controller=new AbortController(),cancel=()=>controller.abort();process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
try{
 r.source_before=runtimeSource();r.budget_before=budget.status();assert.deepEqual(r.budget_before,plan.budget_before)
 writeFileSync(formalPreparationRoot+'/attempt-v2.json',JSON.stringify({parent_pid:process.pid,time:r.time,contract_sha256:formalSHA(readFileSync(continuationContractPath)),source:r.source_before,maximum_provider_calls:0,maximum_keyword_queries:0,budget_before:r.budget_before})+'\n',{flag:'wx',mode:0o600})
 for(const [name,args,timeoutMs] of [['same-round original7 audited images',['scripts/verify-image-audits.mjs','--retain-images'],590000],['actual HTTPS corpus-only100DOCX/1000chunks/reused-keyword checkpoint',['scripts/verify-identity-wiring.mjs','--audited-images','--keyword-proof','--formal-preparation-v2'],590000]]){
  if(name.startsWith('actual'))writeFileSync(formalPreparationRoot+'/claim-v2.json',JSON.stringify({parent_pid:process.pid,phase:'audited-zero-model-corpus-continuation',contract_sha256:formalSHA(readFileSync(continuationContractPath)),budget_before:r.budget_before})+'\n',{flag:'wx',mode:0o600})
  const stage=await runStage({name,command:process.execPath,args,timeoutMs},{signal:controller.signal,onStart:console.log});r.stages.push(stage);assert.equal(stage.exitCode,0,'Required C3 preparation stage failed')
 }
 const wiring=JSON.parse(readFileSync('output/identity-wiring/results.json'));assert.equal(wiring.exit_code,0)
 const rows=wiring.results.filter(x=>x.label==='C3 zero-model formal corpus and actual keyword baseline checkpoint');assert.equal(rows.length,1);r.prepared={path:rows[0].path,sha256:rows[0].sha256};assert.equal(formalSHA(readFileSync(r.prepared.path)),r.prepared.sha256)
 r.exit_code=0
}catch(e){r.error=e.message;console.error(e.message)}finally{
 try{const reports=Object.fromEntries(['output/mysql-image-verify/results.json','output/application-image-verify/results.json'].map(p=>{try{return[p,JSON.parse(readFileSync(p))]}catch{return[p,null]}}));r.cleanup=await cleanupImageTags(retainedImageTags(reports,started));if(!r.cleanup.every(x=>x.ok))r.exit_code=1;r.source_after=runtimeSource();r.source_unchanged=JSON.stringify(r.source_before)===JSON.stringify(r.source_after);r.budget_after=budget.status();assert.deepEqual(r.budget_after,r.budget_before);assert.ok(r.source_unchanged)}catch(e){r.exit_code=1;r.finalization_error=e.message}
 r.finished_at=new Date().toISOString();writeFileSync(formalPreparationRoot+'/results-v2.json',JSON.stringify(r,null,2)+'\n');process.off('SIGINT',cancel);process.off('SIGTERM',cancel);release()
}
console.log('Zero-model C3 preparation exit '+r.exit_code);process.exitCode=r.exit_code
