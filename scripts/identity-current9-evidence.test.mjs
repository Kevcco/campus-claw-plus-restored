import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateCurrent9Evidence,historical8Report,current9Labels,prepared9Expected} from './identity-current9-evidence.mjs'
const contract=JSON.parse(readFileSync('docs/contracts/semantic-runtime-verification-v1.json','utf8'))
function fixture(){
 const artifacts=structuredClone(contract.retained8.extracted_artifacts)
 const prepared={exit_code:0,ddl_boundaries:12,source_unchanged:true,private_env_removed:true,time:'2026-11-21T00:00:00Z',mysql_final_state:{status:'running',oom_killed:false},cleanup:[{absent:true}],results:Object.entries(prepared9Expected).map(([label,exit_code])=>({label,exit_code})),backup8:{bytes:10,sha256:'1'.repeat(64)},backup9:{bytes:12,sha256:'2'.repeat(64)}}
 return {time:'2026-11-21T00:05:00Z',current_target:9,retained_schema8:{schema_target:8,go_version:'1.27.4',retention:structuredClone(contract.retained8),artifacts},results:[
 {label:'DI-SC-15 record actual accepted5 retained6 and candidate8 artifact IDs',exit_code:0,output:artifacts.map(a=>a.binary_sha256+'  /fixtures/'+a.role).join('\n')+'\n'},
 {label:current9Labels.ids,exit_code:0,output:'3'.repeat(64)+'  /fixtures/server\n'+'4'.repeat(64)+'  /fixtures/identity-admin\n'},
 {label:current9Labels.matrix,exit_code:0,output:'accepted8 rejects9, current9 rejects8 and accepts9; saved session/TXT/PDF/Word/pending/original202 preserved; no model request\n--- PASS: TestDIActualEightNineMatrix (0.10s)\n'},
 {label:current9Labels.component,exit_code:0},{label:current9Labels.report,exit_code:0,report:prepared}]}
}
test('DI-SC-25 exact accepted8 role projection preserves raw report and requires independent current9',()=>{
 const report=fixture(),original=structuredClone(report)
 assert.equal(validateCurrent9Evidence(report).target,9)
 const historic=historical8Report(report)
 assert.ok(historic.results[0].output.includes('/fixtures/server'))
 assert.deepEqual(report,original)
})
test('DI-SC-25 forged/missing/duplicate roles, skipped matrix, omitted boundaries and cleanup failures block',()=>{
 const mutations=[r=>r.current_target=8,r=>r.retained_schema8.artifacts[0].binary_sha256='a'.repeat(64),r=>r.results[0].output=r.results[0].output.replace('pre09-server','server'),r=>r.results.push(structuredClone(r.results[1])),r=>r.results[2].output+='--- SKIP: other (0.00s)\n',r=>r.results[4].report.ddl_boundaries=11,r=>r.results[4].report.results.pop(),r=>r.results[4].report.results.find(x=>x.label==='strict committed structure guard red').exit_code=0,r=>r.results[4].report.cleanup=[{exit_code:1}],r=>r.results[4].report.source_unchanged=false,r=>r.results.push({label:'cleanup',exit_code:1})]
 for(const mutate of mutations){const report=fixture();mutate(report);assert.throws(()=>historical8Report(report))}
})
