import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {loadRollback8Contract,validateRollback8Audit,validateRollback8Runtime,checksum} from './schema8-https-contract.mjs'
import {runtimeSourceParallel} from './runtime-source.mjs'
import {ProjectBudget,projectProfile} from './model-budget-project.mjs'

export async function verifySchema8HTTPS(){
 const contract=loadRollback8Contract(),audit=validateRollback8Audit(JSON.parse(readFileSync('output/schema8-image-verify/results.json')))
 const current=JSON.parse(readFileSync('output/application-image-verify/results.json'))
 assert.equal(checksum(readFileSync('output/application-image-verify/results.json')),audit.current_reports.app_sha256)
 assert.equal(checksum(readFileSync('output/mysql-image-verify/results.json')),audit.current_reports.mysql_sha256)
 const currentAdmin=current.summaries.find(s=>s.service==='admin').image_id
 assert.notEqual(currentAdmin,audit.services.admin.image)
 const budget=()=>existsSync(projectProfile().binding)?new ProjectBudget().status():null
 const before=await runtimeSourceParallel(),budgetBefore=budget()
 if(budgetBefore){assert.equal(budgetBefore.currency,'CNY');assert.equal(budgetBefore.limit_units,20000000);assert.equal(budgetBefore.breached,false);assert.ok(budgetBefore.charged>=contract.budget_before.charged&&budgetBefore.held>=contract.budget_before.held,'Do not reset budget or release retained unknown')}
 const runId='campus-schema8-https-'+randomBytes(6).toString('hex')
 const directory=resolve('output/schema8-https-verify');mkdirSync(directory,{recursive:true})
 const cfg=resolve(directory,'driver-'+randomBytes(6).toString('hex')+'.json')
 const auditDir=resolve('output/schema8-image-verify',audit.run_id)
 writeFileSync(cfg,JSON.stringify({run_id:runId,audit,audit_directory:auditDir,current_admin:currentAdmin}))
 const v=spawnSync('python',['-B','scripts/schema8_https_runtime.py',cfg],{encoding:'utf8',timeout:300000,maxBuffer:2<<20,env:{...process.env,PYTHONUTF8:'1'}})
 writeFileSync(cfg.replace('.json','.txt'),(v.stdout??'')+(v.stderr??''))
 const resultPath=directory+'/'+runId+'/results.json'
 assert.ok(existsSync(resultPath),'New runtime produced no report; never overwrite an older attempt')
 const result=JSON.parse(readFileSync(resultPath));assert.equal(result.run_id,runId)
 result.driver_exit=v.status;result.source_before=before;result.source_after=await runtimeSourceParallel();result.budget_before=budgetBefore;result.budget_after=budget()
 if(v.status!==0)result.exit_code=1
 if(v.status===0&&result.exit_code===0){
  const responseFile=directory+'/'+runId+'/response-contracts.json'
  const check=spawnSync(process.execPath,['scripts/schema8-https-responses.mjs',resultPath,responseFile],{encoding:'utf8',timeout:15000,maxBuffer:1<<20})
  writeFileSync(directory+'/'+runId+'/response-contracts.txt',(check.stdout??'')+(check.stderr??''))
  if(check.status!==0)result.exit_code=1
  else result.response_contracts=JSON.parse(readFileSync(responseFile))
 }
 try{assert.equal(v.status,0,'Exact8 HTTPS runtime failed; original diagnostics retained');assert.equal(result.exit_code,0,'Actual8 response contract check failed');assert.deepEqual(result.source_after,before);assert.deepEqual(result.budget_after,budgetBefore);validateRollback8Runtime(result,audit)}
 catch(error){result.exit_code=1;result.validation_error=error.message}
 writeFileSync(directory+'/'+result.run_id+'/results.json',JSON.stringify(result,null,2)+'\n');writeFileSync(directory+'/results.json',JSON.stringify(result,null,2)+'\n')
 assert.equal(result.exit_code,0,'Exact8 HTTPS restore failed: '+(result.error??result.validation_error??'see original report'))
 return {path:'output/schema8-https-verify/results.json',sha256:checksum(readFileSync(directory+'/results.json')),run_id:result.run_id,rto_ms:result.rto_ms,exit_code:0}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve('scripts/schema8-https-runtime.mjs'))await verifySchema8HTTPS()
