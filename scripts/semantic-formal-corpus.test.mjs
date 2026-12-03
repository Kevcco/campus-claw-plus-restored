import {readBeforePublicAudit,readPreviousFormalRunner} from './public-audit-history.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {loadCorpusContinuation,loadFormalPlan,formalSHA,streamOwnedCheckpoint} from './semantic-formal-preparation.mjs'
test('DI-SC-20/24 corpus-only continuation requires the actual completed100 baseline and preserves original baseline executable',()=>{
 assert.throws(()=>loadCorpusContinuation(readPreviousFormalRunner),/Frozen C3 input changed/)
 const c=loadCorpusContinuation(readBeforePublicAudit),base=loadFormalPlan(readBeforePublicAudit);assert.equal(c.new_keyword_queries,0);assert.equal(c.model_provider_calls,0)
 const p=JSON.parse(readFileSync(c.previous_keyword_directory+'/results.json'));assert.equal(p.queries,100);assert.equal(p.exit_code,0)
 assert.equal(formalSHA(readFileSync(base.preparation.baseline_driver)),base.preparation.baseline_driver_sha256)
 const source=readFileSync('scripts/verify-semantic-formal-corpus.py','utf8');assert.ok(!source.includes('/api/v1/document-search'));assert.ok(!source.includes('evaluation.score('));assert.ok(source.includes('assert_source_projection('))
})
test('DI-SC-24 corpus-only direct invocation and foreign checkpoint paths are refused before fixtures or writes',()=>{
 const snapshot=()=>existsSync('output/identity-wiring')?{exists:true,entries:readdirSync('output/identity-wiring').sort()}:{exists:false,entries:[]}
 const before=snapshot(),p=spawnSync(process.execPath,['scripts/verify-identity-wiring.mjs','--audited-images','--formal-preparation-v2'],{encoding:'utf8',timeout:10000,maxBuffer:1<<20})
 assert.equal(p.status,1);assert.match(p.stderr,/AssertionError/);assert.deepEqual(snapshot(),before)
 assert.throws(()=>streamOwnedCheckpoint('a'.repeat(64),'foreign-private/prepared9.sql',()=>{throw Error('must never execute')}))
 assert.throws(()=>streamOwnedCheckpoint('foreign-container','output/semantic-formal-preparation/private/prepared9.sql',()=>{throw Error('must never execute')}))
})
