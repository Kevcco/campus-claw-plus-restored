import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {validateCorpusContinuationParent} from './semantic-formal-preparation.mjs'
export function verifySemanticFormalCorpus({id,directory,port,compose,evidence,secrets}){
 validateCorpusContinuationParent();assert.match(id,/^campus-wiring-[a-f0-9]{12}$/)
 const artifacts=resolve('output/semantic-keyword',id);assert.ok(!existsSync(artifacts));mkdirSync(artifacts,{recursive:true})
 const origin='https://campus.test:'+port,backend=resolve(directory,'backend.env'),before=readFileSync(backend,'utf8');assert.equal((before.match(/^AUTH_TRUSTED_ORIGIN=/gm)??[]).length,1)
 writeFileSync(backend,before.replace(/^AUTH_TRUSTED_ORIGIN=.*$/m,'AUTH_TRUSTED_ORIGIN='+JSON.stringify(origin)))
 compose('C3 corpus-only actual published same-origin fixture',['up','-d','--no-deps','--force-recreate','--wait','--wait-timeout','45','backend'])
 const mysql=compose('C3 corpus-only owned MySQL identity',['ps','-q','mysql']).trim(),cfg=resolve(directory,'formal-corpus.json');assert.match(mysql,/^[a-f0-9]{64}$/)
 writeFileSync(cfg,JSON.stringify({root:resolve('.'),directory,artifacts,origin,port,mysql,id}))
 const v=spawnSync('python',['-B','scripts/verify-semantic-formal-corpus.py',cfg],{encoding:'utf8',timeout:240000,maxBuffer:2<<20,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}})
 const issued=resolve(directory,'keyword-private-values.json');if(existsSync(issued))secrets.push(...JSON.parse(readFileSync(issued)))
 const clean=t=>secrets.reduce((s,x)=>x?s.replaceAll(x,'<private>'):s,String(t));writeFileSync(artifacts+'/driver.txt',clean((v.stdout??'')+(v.stderr??'')))
 assert.equal(v.status,0,'Corpus-only actual preparation failed; preserved original formal queries were not replayed')
 const r=JSON.parse(readFileSync(artifacts+'/results.json'));assert.equal(r.exit_code,0);assert.equal(r.documents,100);assert.equal(r.actual_chunks,1000);assert.equal(r.queries,0);assert.equal(r.completed_keyword_queries_reused,100);assert.equal(r.model_calls,0);assert.equal(r.source_projection_matches_prior,true)
 evidence.push({label:'C3 actual corpus-only recreation preserving completed100 keyword results',exit_code:0,documents:100,chunks:1000,new_keyword_queries:0,provider_calls:0,path:artifacts+'/results.json'})
}
