import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{mkdirSync,readFileSync,writeFileSync,unlinkSync,existsSync}from'node:fs'
import{resolve,dirname}from'node:path'
import{randomBytes,createHash}from'node:crypto'
import{reviewedPublicFingerprints}from'./public-secret-review.mjs'
import{projectPrefixConfig}from'./public-secret-prefix.mjs'

assert.equal(process.argv.length,2)
const id='campus-semantic-source-review-'+randomBytes(6).toString('hex'),dir=resolve('output/semantic-source-review/'+id),fixture=dir+'/source'
const review=JSON.parse(readFileSync('docs/contracts/public-source-secret-review.json')),entry=review.entries.find(e=>e.classification==='public-semantic-source-key-sha256')
assert.ok(entry);const [outer,member]=entry.file.split('!'),source=readFileSync(outer),sha=b=>createHash('sha256').update(b).digest('hex')
assert.equal(sha(source),entry.outer_sha256)
mkdirSync(dirname(fixture+'/'+outer),{recursive:true});writeFileSync(fixture+'/'+outer,source)
const subset={status:review.status,scanner:review.scanner,entries:[entry]},reviewFile=dir+'/review.json',ignore=dir+'/reviewed-ignore',empty=dir+'/empty-ignore',config=dir+'/prefix.toml',payload=dir+'/synthetic.json'
writeFileSync(reviewFile,JSON.stringify(subset));writeFileSync(ignore,reviewedPublicFingerprints(subset,path=>readFileSync(fixture+'/'+path)).join('\n')+'\n');writeFileSync(empty,'');writeFileSync(config,projectPrefixConfig)
const binary=resolve('output/tools/gitleaks-8.30.1/'+(process.platform==='win32'?'gitleaks.exe':'gitleaks')),results=[]
function run(label,command,args,want,cwd){const r=spawnSync(command,args,{cwd,encoding:'utf8',timeout:30000,maxBuffer:2<<20});writeFileSync(dir+'/'+label+'.txt',(r.stdout??'')+(r.stderr??''));results.push({label,exit_code:r.status,expected:want});assert.equal(r.status,want,label);return r}
function scan(label,prefix,want){return run(label,binary,['dir','.', '--config='+(prefix?config:resolve('.gitleaks.toml')),'--gitleaks-ignore-path='+(prefix?empty:ignore),'--redact=100','--no-banner','--max-archive-depth','6','--report-path='+dir+'/'+label+'.json'],want,fixture)}
let code=1
try{
 run('normal-binding',process.execPath,['scripts/public-secret-review.mjs','--validate',reviewFile,fixture],0)
 scan('reviewed-green',false,0);scan('prefix-green',true,0)
 writeFileSync(payload,JSON.stringify({value:'sk-proj-'+randomBytes(48).toString('hex')}),{mode:0o600,flag:'wx'})
 const mutate="import pathlib,zipfile,io,json,sys; p=pathlib.Path(sys.argv[1]); z=zipfile.ZipFile(io.BytesIO(p.read_bytes())); n=sys.argv[2]; v=json.loads(z.read(n)); v['sources'][0]['source_key']=json.loads(pathlib.Path(sys.argv[3]).read_text())['value']; out=io.BytesIO(); w=zipfile.ZipFile(out,'w'); [(w.writestr(i,json.dumps(v,ensure_ascii=False,separators=(',',':')).encode() if i.filename==n else z.read(i.filename))) for i in z.infolist()]; w.close(); p.write_bytes(out.getvalue())"
 run('mutate-owned-member', 'python',['-B','-c',mutate,fixture+'/'+outer,member,payload],0)
 run('same-member-binding-red',process.execPath,['scripts/public-secret-review.mjs','--validate',reviewFile,fixture],1)
 scan('same-member-prefix-red',true,1)
 const findings=JSON.parse(readFileSync(dir+'/same-member-prefix-red.json'));assert.equal(findings.length,1);assert.equal(findings[0].RuleID,'campus-openai-project-key')
 writeFileSync(fixture+'/'+outer,source);unlinkSync(payload)
 run('restored-binding',process.execPath,['scripts/public-secret-review.mjs','--validate',reviewFile,fixture],0)
 scan('restored-green',false,0);scan('restored-prefix-green',true,0)
 assert.equal(sha(readFileSync(outer)),entry.outer_sha256);code=0
}finally{
 if(existsSync(payload))unlinkSync(payload)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'one exact independently recomputed SQL source-key manifest; same ZIP/member/line project-key replacement rejects binding and actual no-exception prefix scanner; no project model/wallet',public_outer_unchanged:sha(readFileSync(outer))===entry.outer_sha256,synthetic_credential_removed:!existsSync(payload),results},null,2)+'\n')
}
console.log('Specific semantic source review exit '+code+': '+dir);process.exitCode=code
