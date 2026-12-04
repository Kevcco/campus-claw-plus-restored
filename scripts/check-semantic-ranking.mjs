import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'

assert.equal(process.argv.length,2)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const profile=JSON.parse(readFileSync('docs/contracts/semantic-v1/profile-v1.json'))
const evidence=JSON.parse(readFileSync('reports/changes/04E/semantic-calibration/evidence-manifest.json'))
const archive='reports/changes/04E/semantic-calibration/originals.zip'
assert.equal(sha(readFileSync(archive)),evidence.archive.sha256)
assert.equal(evidence.archive.sha256,'97ab856e24493266d236896f412a6f2ee91aeead9a665d9653060cbef3f5bc49')
const name='campus-semantic-rank-'+randomBytes(6).toString('hex'),folder=resolve('output/semantic-ranking/'+name)
mkdirSync(folder+'/input',{recursive:true})
mkdirSync(folder+'/package')
for(const file of ['rank.go','rank_test.go','native_proof_test.go'])copyFileSync('backend/internal/semantic/'+file,folder+'/package/'+file)
writeFileSync(folder+'/package/go.mod','module campusclaw-semantic-proof\n\ngo 1.27.0\n')
const rankSource=readFileSync(folder+'/package/rank.go','utf8')
assert.match(rankSource,new RegExp('ProfileID\\s*= "'+profile.profile_sha256+'"'))
for(const[name,value]of Object.entries({Dimensions:4096,RRFK:60,CandidateLimit:100,MinimumCosine:profile.identity.no_answer.cosine,MinimumGap:profile.identity.no_answer.top1_minus_top10}))assert.equal(Number(rankSource.match(new RegExp('\\b'+name+'\\s*= ([0-9.]+)'))?.[1]),value)
const sources=['backend/internal/semantic/rank.go','backend/internal/semantic/rank_test.go','backend/internal/semantic/native_proof_test.go','scripts/check-semantic-ranking.mjs','docs/contracts/semantic-v1/profile-v1.json',archive,'reports/changes/04E/semantic-calibration/evidence-manifest.json']
const before=sources.map(path=>({path,sha256:sha(readFileSync(path))}))
const selected=['development-plan.json','vectors.f32','selection/vector-rankings.json','selection/hybrid-rankings.json']
const extract="import sys,zipfile,pathlib,json; z=zipfile.ZipFile(sys.argv[1]); root=pathlib.Path(sys.argv[2]); names=json.loads(sys.argv[3]); assert not root.is_symlink(); [(root/pathlib.PurePosixPath(n).name).write_bytes(z.read(n)) for n in names if z.getinfo(n).file_size<=6000000]"
const prepared=spawnSync('python',['-B','-c',extract,archive,folder+'/input',JSON.stringify(selected)],{encoding:'utf8',timeout:10000,maxBuffer:1<<20})
writeFileSync(folder+'/extract.txt',(prepared.stdout??'')+(prepared.stderr??''))
assert.equal(prepared.status,0,'Cannot restore exact public development proof')
for(const path of selected){const entry=evidence.members.find(m=>m.path===path);assert.ok(entry);assert.equal(sha(readFileSync(folder+'/input/'+path.split('/').at(-1))),entry.sha256)}
const planBytes=readFileSync(folder+'/input/development-plan.json'),plan=JSON.parse(planBytes)
assert.equal(sha(planBytes),profile.calibration.input_plan_sha256);assert.equal(plan.cohort,'development')
const vectors=readFileSync(folder+'/input/vectors.f32');assert.equal(sha(vectors),profile.calibration.vectors_sha256)
const items=plan.batches.flatMap(b=>b.items.map(i=>({...i,role:b.role})))
const documents=items.map((item,index)=>({...item,offset:index*16384})).filter(i=>i.role==='document')
const index=new Map(documents.map((d,i)=>[d.key,i]))
const selections=Object.fromEntries(['vector','hybrid'].map(mode=>[mode,JSON.parse(readFileSync(folder+'/input/'+mode+'-rankings.json'))]))
const questions=items.map((item,index)=>({...item,offset:index*16384})).filter(i=>i.role==='query')
const reference={vector_sha256:sha(vectors),documents:documents.map(d=>({key:sha(d.key),quote:d.input.slice(d.input.indexOf('\n')+1),offset:d.offset})),questions:questions.map(q=>{
 assert.ok(q.input.startsWith(profile.identity.query_instruction))
 return{query:q.input.slice(profile.identity.query_instruction.length),offset:q.offset,...Object.fromEntries(['vector','hybrid'].map(mode=>{
  const row=selections[mode].rows.find(r=>r.question_id===q.key);assert.ok(row)
  const indices=row.hits.map(hit=>{const i=index.get(hit.chunk_key);assert.notEqual(i,undefined);assert.equal(documents[i].input.slice(documents[i].input.indexOf('\n')+1),hit.quote);return i})
  return[mode,indices]
 }))}
})}
writeFileSync(folder+'/input/reference.json',JSON.stringify(reference)+'\n')
const toolchain=JSON.parse(readFileSync('scripts/toolchain.json'))
let code=1
const phases=[]
function run(phase,args,expected){
 const result=spawnSync('docker',['run','--rm','--name',name+'-'+phase,'--label','campus.semantic.rank='+name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','GOTOOLCHAIN=local','-v',folder+'/package:/src:ro','-v',folder+'/input:/input:ro','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',toolchain.goImage,'go','test','-count=1',...args],{encoding:'utf8',timeout:60000,maxBuffer:2<<20})
 const log=(result.stdout??'')+(result.stderr??'');writeFileSync(folder+'/'+phase+'.txt',log);phases.push({phase,exit_code:result.status,log_sha256:sha(Buffer.from(log))})
 assert.equal(result.status,expected,'Native rank '+phase+' failed: '+folder)
 return log
}
try{
 const log=run('normal',['-tags','semanticproof','-v','.'],0)
 assert.match(log,/--- PASS: TestNativeDevelopmentRankCompatibility/)
 assert.equal((log.match(/--- PASS:/g)??[]).length,9);assert.ok(!log.includes('SKIP'))
 const guard='vectors[0].score-tenth >= MinimumGap'
 assert.equal(rankSource.split(guard).length,2)
 writeFileSync(folder+'/package/rank.go',rankSource.replace(guard,'vectors[0].score-tenth >= -100'))
 const red=run('gap-red',['-v','-run','^TestDI21NoAnswerGapAndExplicitLiteralEvidence$','.'],1)
 assert.match(red,/undiscriminated vectors/)
 writeFileSync(folder+'/package/rank.go',rankSource)
 assert.match(run('gap-restored',['-v','-run','^TestDI21NoAnswerGapAndExplicitLiteralEvidence$','.'],0),/--- PASS:/)
 code=0
}finally{
 for(const phase of ['normal','gap-red','gap-restored']){
 const target=name+'-'+phase
 const list=spawnSync('docker',['container','ls','-a','--filter','name=^/'+target+'$','--format','{{.Names}}'],{encoding:'utf8',timeout:10000});assert.equal(list.status,0)
 if(list.stdout.trim()){
  assert.equal(list.stdout.trim(),target)
  const inspect=spawnSync('docker',['inspect',target],{encoding:'utf8',timeout:10000});assert.equal(inspect.status,0);assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels['campus.semantic.rank'],name)
  assert.equal(spawnSync('docker',['rm','-f',target],{encoding:'utf8',timeout:10000}).status,0)
 }
 }
 const unchanged=before.every(s=>sha(readFileSync(s.path))===s.sha256)
 writeFileSync(folder+'/results.json',JSON.stringify({exit_code:code,scope:'Go production rank kernel compared with sealed Python ranks for20 existing real development vectors x2 modes; no model/quality evaluation or formal questions',profile_id:profile.profile_sha256,sources:before,source_unchanged:unchanged,tests:9,rows:40,phases,reference_sha256:sha(readFileSync(folder+'/input/reference.json')),cleanup:'exact owned containers absent'},null,2)+'\n')
 assert.ok(unchanged)
}
console.log('DI-SC-20/21/23: Go rank9 tests and40 sealed native development rank comparisons passed. '+folder)
