import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'

// Explicit optional C1.1 proof. Default suites and service/API budgets stay intact.
export function addSemanticFixture(seed,secrets,password){
 seed.classes.push({key:'semantic-a',name:'Semantic A'},{key:'semantic-b',name:'Semantic B'})
 for(let i=1;i<=9;i++){
  const credential=password();secrets.push(credential)
  seed.users.push({username:'semantic-teacher-'+i,password:credential,role:'teacher',class_keys:i===9?['semantic-a','semantic-b']:['semantic-a']})
 }
 const credential=password();secrets.push(credential)
 seed.users.push({username:'semantic-student',password:credential,role:'student',class_keys:['semantic-a']})
}

export function verifySemanticKeyword({id,directory,port,compose,evidence,secrets}){
 const contract=JSON.parse(readFileSync('docs/contracts/semantic-corpus/keyword-baseline.json'))
 assert.equal(contract.status,'owner-frozen-local-baseline');assert.equal(contract.model_calls,0)
 const artifacts=resolve('output/semantic-keyword',id),root=resolve('.')
 assert.equal(dirname(artifacts),resolve('output/semantic-keyword'))
 mkdirSync(artifacts,{recursive:true})
 const origin='https://campus.test'+(port===443?'':':'+port)
 const backend=resolve(directory,'backend.env'),before=readFileSync(backend,'utf8')
 assert.equal((before.match(/^AUTH_TRUSTED_ORIGIN=/gm)??[]).length,1)
 writeFileSync(backend,before.replace(/^AUTH_TRUSTED_ORIGIN=.*$/m,'AUTH_TRUSTED_ORIGIN='+JSON.stringify(origin)),{mode:0o600})
 compose('DI keyword actual published same-origin fixture',['up','-d','--no-deps','--force-recreate','--wait','--wait-timeout','45','backend'])
 const mysql=compose('DI keyword owned MySQL identity',['ps','-q','mysql']).trim();assert.match(mysql,/^[a-f0-9]{64}$/)
 const config=resolve(directory,'semantic-keyword.json')
 writeFileSync(config,JSON.stringify({root,directory,artifacts,origin,port,mysql,id}),{mode:0o600})
 const result=spawnSync('python',['-B',resolve('scripts/verify-semantic-keyword.py'),config],{
  encoding:'utf8',timeout:240000,maxBuffer:2<<20,windowsHide:true,
  env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}})
 const issued=resolve(directory,'keyword-private-values.json')
 if(existsSync(issued)){
  const values=JSON.parse(readFileSync(issued));assert.ok(Array.isArray(values)&&values.every(v=>typeof v==='string'&&v.length>0&&v.length<=8192))
  secrets.push(...values)
 }
 const redact=text=>secrets.reduce((s,value)=>value?s.replaceAll(value,'<redacted>'):s,String(text))
 writeFileSync(resolve(artifacts,'driver.txt'),redact((result.stdout??'')+(result.stderr??'')))
 assert.equal(result.status,0,'Actual keyword baseline failed; inspect '+artifacts)
 const proof=JSON.parse(readFileSync(resolve(artifacts,'results.json')))
 assert.equal(proof.exit_code,0);assert.equal(proof.documents,100);assert.equal(proof.actual_chunks,1000)
 assert.equal(proof.queries,100);assert.equal(proof.model_calls,0);assert.equal(proof.tls_errors_ignored,false)
 assert.deepEqual(proof.authorization,{foreign_read:404,foreign_hits:0,student_write:403,old_session:401})
 assert.equal(proof.sources_rechecked,1000);assert.equal(proof.original_downloads,100)
 assert.equal(proof.metrics.answerable_count,80);assert.equal(proof.metrics.no_answer_count,20)
 evidence.push({label:'DI-SC-20/21 actual HTTPS/SQL keyword baseline',exit_code:0,artifacts,
  documents:100,chunks:1000,queries:100,model_calls:0,metrics:proof.metrics})
}
