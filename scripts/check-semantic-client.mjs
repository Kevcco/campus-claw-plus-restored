import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync}from'node:fs'
import{dirname,resolve}from'node:path'
import{createHash,randomBytes}from'node:crypto'

assert.equal(process.argv.length,2)
const id='campus-semantic-client-'+randomBytes(6).toString('hex'),dir=resolve('output/semantic-client/'+id),tc=JSON.parse(readFileSync('scripts/toolchain.json'))
mkdirSync(dir+'/backend',{recursive:true})
const listed=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(listed.status,0)
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),files=[...new Set(listed.stdout.split('\0').filter(p=>p&&existsSync(p)))],sources=files.map(path=>({path,sha256:sha(path)})),results=[]
for(const path of files){const out=dir+'/'+path;mkdirSync(dirname(out),{recursive:true});copyFileSync(path,out)}
function test(phase,want){
 const r=spawnSync('docker',['run','--rm','--name',id+'-'+phase,'--label','campus.semantic.client='+id,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-count=1','-v',...(phase==='normal'?[]:['-skip','^TestApprovedDocumentWaitBeyondOldTransport$']),'./internal/semanticclient','./internal/semantic'],{encoding:'utf8',timeout:60000,maxBuffer:2<<20})
 const output=(r.stdout??'')+(r.stderr??'');writeFileSync(dir+'/'+phase+'.txt',output);results.push({phase,exit_code:r.status,expected:want});assert.equal(r.status,want,phase+': '+dir);assert.ok(!output.includes('--- SKIP:'));return output
}
let code=1
try{
 const normal=test('normal',0);assert.equal([...normal.matchAll(/^--- PASS: TestDI\w+ /gm)].length,19)
 const approvedWait=/^--- PASS: TestApprovedQueryWaitAndShorterCallerDeadline \(\d+(?:\.\d+)?s\)\r?\n/gm
 assert.equal([...normal.matchAll(approvedWait)].length,1,'Exactly one new bounded query-wait group')
 const approvedDocument=/^--- PASS: TestApprovedDocumentWaitBeyondOldTransport \(\d+(?:\.\d+)?s\)\r?\n/gm
 assert.equal([...normal.matchAll(approvedDocument)].length,1)
 const legacy=normal.replace(approvedWait,'').replace(approvedDocument,'')
 assert.equal([...legacy.matchAll(/^--- PASS: Test(?!DI)\w+ /gm)].length,9,'All original nine RPC groups remain required')
 assert.equal([...normal.matchAll(/^--- PASS: Test(?!DI)\w+ /gm)].length,11)
 const p=dir+'/backend/internal/semanticclient/client.go',raw=readFileSync(p,'utf8'),price='new(big.Int).Mul(new(big.Int).Set(n), big.NewInt(100000000)).Cmp(new(big.Int).Mul(big.NewInt(tokens), d)) > 0'
 assert.equal(raw.split(price).length,2);writeFileSync(p,raw.replace(price,'false'))
 try{assert.match(test('price-red',1),/fee boundary|malformed accepted/)}finally{writeFileSync(p,raw)}
 test('price-restored',0)
 const bound='maximum = 17185';assert.equal(raw.split(bound).length,2);writeFileSync(p,raw.replace(bound,'maximum = 17186'))
 try{assert.match(test('document-bound-red',1),/document byte limit/)}finally{writeFileSync(p,raw)}
 test('document-bound-restored',0);code=0
}finally{
 const unchanged=sources.every(s=>sha(s.path)===s.sha256);assert.ok(unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'original9 plus1 query-wait and1 document-wait actual Go loopback RPC groups and19 semantic domain cases; price/document-byte-cap guards red/restored; no project model/wallet',source_unchanged:unchanged,sources,results},null,2)+'\n')
}
console.log('Semantic client exit '+code+': '+dir);process.exitCode=code
