// RQ-03: current artifacts, historical vectors, isolated synthetic wallet.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {prepareSemanticWiringFixture,cleanupSemanticWiringFixture,verifySemanticWiringBudget} from './semantic-wiring-fixture.mjs'

const root=resolve('.'),id='campus-wiring-'+randomBytes(6).toString('hex')
const directory=resolve('output/identity-wiring',id),out=resolve('output/rag-quality-20261201',id)
mkdirSync(directory,{recursive:true});mkdirSync(out,{recursive:true})
const secrets=[],evidence=[],images=JSON.parse(readFileSync('output/application-image-verify/results.json'))
assert.equal(images.exit_code,0,'Current image scan must pass first')
assert.equal(images.summaries.filter(r=>r.service).length,6)
const inspect=args=>spawnSync('docker',args,{encoding:'utf8',timeout:30000,maxBuffer:1<<20})
function run(label,args,options={}){
 const child=inspect(args);evidence.push({label,exit_code:child.status})
 assert.equal(child.status,0,label+' failed; private output suppressed')
 console.log(label+': OK');return child.stdout
}
const config=JSON.parse(readFileSync('output/semantic-formal-evaluation/campus-formal-d1dc28076760/config.json'))
Object.assign(config,{root,project_id:id,artifacts:out,model_private_directory:directory,real_provider:false})
for(const r of images.summaries)if(r.service)config.services[r.service].image=r.image_id
const mysql=JSON.parse(readFileSync('output/mysql-image-verify/results.json'))
assert.equal(mysql.exit_code,0)
config.services.mysql.image=mysql.summary.image_id
assert.equal(inspect(['image','inspect','--format','{{.Id}}',config.services.mysql.image]).status,0)
writeFileSync(resolve(out,'config.json'),JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'})
let ok=false
try{
 prepareSemanticWiringFixture({id,directory,run,secrets})
 const child=spawnSync('python',['scripts/rag_readiness.py',resolve(out,'config.json')],{encoding:'utf8',timeout:300000,maxBuffer:2<<20})
 const output=(child.stdout??'')+(child.stderr??'');assert.ok(secrets.every(s=>!output.includes(s)))
 writeFileSync(resolve(out,'runtime.log'),output)
 console.log(output)
 assert.equal(child.status,0,'Readiness failed; inspect '+out)
 verifySemanticWiringBudget({id,directory,run,evidence});ok=true
}finally{
 cleanupSemanticWiringFixture({id,directory,run,inspect})
 writeFileSync(resolve(out,'controller.json'),JSON.stringify({exit_code:ok?0:1,project:id,evidence,real_wallet_mounted:false,provider_calls:0},null,2)+'\n')
 console.log('Readiness evidence: '+out)
}
