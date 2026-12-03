import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,existsSync,unlinkSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {publicSourceHash as sha} from './public-secret-review.mjs'
import {projectPrefixConfig} from './public-secret-prefix.mjs'
const c=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-source-secret-review-v1.json')),dir=resolve('output/development-source-review/campus-dev-review-'+randomBytes(6).toString('hex')),fixture=resolve(dir,'fixture'),results=[]
mkdirSync(fixture,{recursive:true});const reviewFile=dir+'/review.json',ignore=dir+'/ignore',empty=dir+'/empty',config=dir+'/project-prefix.toml',payload=dir+'/synthetic.json',binary=resolve('output/tools/gitleaks-8.30.1/'+(process.platform==='win32'?'gitleaks.exe':'gitleaks'))
writeFileSync(reviewFile,JSON.stringify({status:'owner-reviewed-specific-findings',scanner:'8.30.1',entries:c.added_entries}));writeFileSync(ignore,c.added_entries.map(e=>e.fingerprint).join('\n')+'\n');writeFileSync(empty,'');writeFileSync(config,projectPrefixConfig)
for(const e of c.added_entries){const outer=e.file.split('!')[0],p=resolve(fixture,outer);assert.ok(p.startsWith(fixture+'/')||p.startsWith(fixture+'\\'));mkdirSync(dirname(p),{recursive:true});writeFileSync(p,readFileSync(outer))}
const run=(label,command,args,want,cwd)=>{const r=spawnSync(command,args,{cwd,encoding:'utf8',timeout:30000,maxBuffer:1<<20});writeFileSync(dir+'/'+label+'.txt',(r.stdout??'')+(r.stderr??''));results.push({label,exit_code:r.status,expected:want});assert.equal(r.status,want,label);return r}
const binding=(label,want)=>run(label,process.execPath,['scripts/public-secret-review.mjs','--validate',reviewFile,fixture],want)
const scan=(label,prefix,want)=>run(label,binary,['dir','.', '--config='+(prefix?config:resolve('.gitleaks.toml')),'--gitleaks-ignore-path='+(prefix?empty:ignore),'--redact=100','--no-banner','--max-archive-depth','6','--report-path='+dir+'/'+label+'.json'],want,fixture)
let code=1
try{
 binding('normal-binding',0);scan('reviewed-green',false,0);scan('prefix-green',true,0)
 for(let i=0;i<c.added_entries.length;i++){
  const entry=c.added_entries[i],[outer,member]=entry.file.split('!'),original=readFileSync(outer)
  writeFileSync(payload,JSON.stringify({value:'sk-proj-'+randomBytes(48).toString('hex')}),{flag:'wx',mode:0o600})
  const mutate="import pathlib,zipfile,io,json,sys; p=pathlib.Path(sys.argv[1]); z=zipfile.ZipFile(io.BytesIO(p.read_bytes())); n=sys.argv[2]; v=json.loads(z.read(n)); v['documents'][0]['key']=json.loads(pathlib.Path(sys.argv[3]).read_bytes())['value']; out=io.BytesIO(); w=zipfile.ZipFile(out,'w'); [(w.writestr(i,json.dumps(v,ensure_ascii=False,separators=(',',':')).encode() if i.filename==n else z.read(i.filename))) for i in z.infolist()]; w.close(); p.write_bytes(out.getvalue())"
  run('mutate-'+i,'python',['-B','-c',mutate,fixture+'/'+outer,member,payload],0)
  binding('same-member-binding-red-'+i,1);scan('same-member-prefix-red-'+i,true,1)
  const found=JSON.parse(readFileSync(dir+'/same-member-prefix-red-'+i+'.json'));assert.equal(found.length,1);assert.equal(found[0].RuleID,'campus-openai-project-key')
  writeFileSync(fixture+'/'+outer,original);unlinkSync(payload);binding('restored-binding-'+i,0)
 }
 scan('restored-green',false,0);scan('restored-prefix-green',true,0);code=0
}finally{
 if(existsSync(payload))unlinkSync(payload)
 const unchanged=c.added_entries.every(e=>sha(readFileSync(e.file.split('!')[0]))===e.outer_sha256)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'Two independently recomputed public development source-key reference archives; same ZIP/member/line synthetic project-key mutation must reject binding and zero-exception prefix scanner. No provider or project wallet.',source_unchanged:unchanged,synthetic_credential_removed:!existsSync(payload),results},null,2)+'\n');assert.ok(unchanged)
}
console.log('Specific development source review exit '+code+': '+dir);process.exitCode=code
