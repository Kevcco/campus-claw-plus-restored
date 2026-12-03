import {readBeforePublicAudit,readPreviousFormalRunner} from './public-audit-history.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {loadCorpusContinuation,loadFormalPlan,formalSHA,streamOwnedCheckpoint} from './semantic-formal-preparation.mjs'

// Unit tests read the already published, hash-bound receipts. Real continuation
// keeps its default filesystem reader and requires its local live checkpoint.
function archivedPredecessors(){
 const root='reports/changes/04E/semantic-formal-preparation/'
 const manifest=JSON.parse(readFileSync(root+'keyword-v1-checkpoint-failed-manifest.json'))
 const archive=root+manifest.archive.file
 assert.equal(formalSHA(readFileSync(archive)),manifest.archive.sha256)
 const members={
  'output/semantic-formal-preparation/results-v1.json':'parent/results-v1.json',
  'output/semantic-formal-preparation/attempt-v1.json':'parent/attempt-v1.json',
  'output/semantic-keyword/campus-wiring-3ffffa0a4f44/results.json':'keyword/results.json',
  'output/semantic-keyword/campus-wiring-3ffffa0a4f44/rankings.json':'keyword/rankings.json',
  'output/semantic-keyword/campus-wiring-3ffffa0a4f44/persistent-rows.json':'keyword/persistent-rows.json',
 }
 const p=spawnSync('python',['-I','-c','import sys,json,zipfile,base64; z=zipfile.ZipFile(sys.argv[1]); names=json.load(sys.stdin); print(json.dumps({n:base64.b64encode(z.read(n)).decode("ascii") for n in names}))',archive],{input:JSON.stringify(Object.values(members)),encoding:'utf8',timeout:10000,maxBuffer:4<<20})
 assert.equal(p.status,0,p.stderr)
 const raw=JSON.parse(p.stdout),receipts=new Map()
 for(const[path,member]of Object.entries(members)){
  const bytes=Buffer.from(raw[member],'base64')
  assert.equal(formalSHA(bytes),manifest.archive.members.find(x=>x.path===member).sha256)
  receipts.set(path,bytes)
 }
 return receipts
}
test('DI-SC-20/24 corpus-only continuation requires the actual completed100 baseline and preserves original baseline executable',()=>{
 assert.throws(()=>loadCorpusContinuation(readPreviousFormalRunner),/Frozen C3 input changed/)
 const receipts=archivedPredecessors(),read=path=>receipts.get(path)??readBeforePublicAudit(path)
 const c=loadCorpusContinuation(read),base=loadFormalPlan(readBeforePublicAudit);assert.equal(c.new_keyword_queries,0);assert.equal(c.model_provider_calls,0)
 const p=JSON.parse(read(c.previous_keyword_directory+'/results.json'));assert.equal(p.queries,100);assert.equal(p.exit_code,0)
 for(const path of receipts.keys())assert.throws(()=>loadCorpusContinuation(p=>p===path?Buffer.from('changed receipt'):read(p)),/Corpus-only predecessor changed/)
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
