import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

export const current9Labels={ids:'DI-SC-25 record independent current9 artifact IDs',matrix:'DI-SC-25 actual accepted8/current9 rejection and preserved HTTP data',component:'DI-SC-25 prepared9 full migration boundaries and independent8/9 restores',report:'DI-SC-25 prepared9 current original report'}
export const prepared9Expected={
 'prepared9 snapshot unit checks':0,'prepared9 all real migration/repair/reverse groups':0,
 'strict committed structure guard red':1,'strict committed structure restored':0,
 'retained8 source creates real populated6 fixture':0,'retained8 source upgrades7 with real OCR/review':0,
 'retained8 source upgrades8 with exact image originals':0,'actual consistent dump8':0,
 'actual populated8 to9':0,'actual consistent dump9':0,'retained8 source rejects upgraded9':1,
 'restore actual8 backup':0,'exact retained8 source validates isolated restored8':0,
 'restore actual9 backup':0,'current9 source validates isolated restored9':0,
 'upgraded9 still intact after separate8/9 restores':0
}
export function validateCurrent9Evidence(report,contract=JSON.parse(readFileSync('docs/contracts/semantic-runtime-verification-v1.json','utf8'))){
 assert.equal(contract.current_target,9);assert.equal(report.current_target,9)
 const one=label=>{const rows=report.results.filter(r=>r.label===label);assert.equal(rows.length,1,label);assert.equal(rows[0].exit_code,0,label);return rows[0]}
 assert.ok(report.results.every(r=>r.exit_code===0),'Every original SQL/cleanup phase must pass')
 const retained=report.retained_schema8
 assert.equal(retained.schema_target,8);assert.equal(retained.go_version,'1.27.4')
 assert.deepEqual(retained.retention,contract.retained8)
 assert.deepEqual(retained.artifacts,contract.retained8.extracted_artifacts)
 const historic=one('DI-SC-15 record actual accepted5 retained6 and candidate8 artifact IDs')
 const sha=(text,name)=>{const found=[...text.matchAll(new RegExp('^([a-f0-9]{64})  /fixtures/'+name+'$','gm'))];assert.equal(found.length,1,'Exact executable role '+name);return found[0][1]}
 for(const artifact of retained.artifacts)assert.equal(sha(historic.output,artifact.role),artifact.binary_sha256)
 assert.ok(!/^\w+  \/fixtures\/(?:server|identity-admin)$/m.test(historic.output),'Current9 cannot occupy historical8 role')
 const current=one(current9Labels.ids),binaries={server:sha(current.output,'server'),admin:sha(current.output,'identity-admin')}
 for(const artifact of retained.artifacts)assert.notEqual(binaries[artifact.service==='backend'?'server':'admin'],artifact.binary_sha256)
 const matrix=one(current9Labels.matrix)
 assert.ok(!/^\s*--- (?:FAIL|SKIP):/m.test(matrix.output))
 assert.equal((matrix.output.match(/^--- PASS: TestDIActualEightNineMatrix \(\d+(?:\.\d+)?s\)$/gm)??[]).length,1)
 assert.ok(matrix.output.includes('accepted8 rejects9, current9 rejects8 and accepts9; saved session/TXT/PDF/Word/pending/original202 preserved; no model request'))
 one(current9Labels.component)
 const prepared=one(current9Labels.report).report
 assert.equal(prepared.exit_code,0);assert.equal(prepared.ddl_boundaries,12)
 assert.equal(prepared.source_unchanged,true);assert.equal(prepared.private_env_removed,true)
 assert.equal(prepared.mysql_final_state.status,'running');assert.equal(prepared.mysql_final_state.oom_killed,false)
 assert.ok(prepared.cleanup.length>0&&prepared.cleanup.every(r=>r.absent===true||r.exit_code===0))
 assert.ok(Date.parse(prepared.time)<=Date.parse(report.time))
 for(const [label,expected] of Object.entries(prepared9Expected)){
  const rows=prepared.results.filter(r=>r.label===label);assert.equal(rows.length,1,label);assert.equal(rows[0].exit_code,expected,label)
  if(rows[0].log)assert.match(rows[0].log_sha256,/^[a-f0-9]{64}$/)
 }
 for(const version of [8,9]){assert.ok(prepared['backup'+version].bytes>0);assert.match(prepared['backup'+version].sha256,/^[a-f0-9]{64}$/)}
 return {target:9,accepted8:retained.artifacts,current9:binaries,ddl_boundaries:12,separate_restores:[8,9],model_requests:0}
}

// Strictly verified historical role projection. Raw evidence retains pre09 paths.
export function historical8Report(report,contract){
 validateCurrent9Evidence(report,contract)
 const copy=structuredClone(report),row=copy.results.find(r=>r.label==='DI-SC-15 record actual accepted5 retained6 and candidate8 artifact IDs')
 row.output=row.output.replaceAll('/fixtures/pre09-server','/fixtures/server').replaceAll('/fixtures/pre09-admin','/fixtures/identity-admin')
 return copy
}
