import {defaultScannerCanary} from './public-secret-canary.mjs'
import assert from 'node:assert/strict'
import {execFile,execFileSync,spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync,unlinkSync} from 'node:fs'
import {readFile,mkdir,copyFile,link,lstat} from 'node:fs/promises'
import {resolve,dirname,sep} from 'node:path'
import {randomBytes} from 'node:crypto'
import {reviewedPublicFingerprints,publicSourceHash as hash} from './public-secret-review.mjs'
import {projectPrefixConfig,projectPrefixRuleId} from './public-secret-prefix.mjs'
import {syntheticSeedFingerprints} from './rollback8-public-seed.mjs'

const root=resolve('.'),directory=resolve('output/public-secret-scan/campus-public-scan-'+randomBytes(6).toString('hex'))
assert.equal(dirname(directory),resolve('output/public-secret-scan'))
mkdirSync(directory,{recursive:true,mode:0o700})
const source=resolve(directory,'source'),review=JSON.parse(readFileSync('docs/contracts/public-source-secret-review.json'))
const binary=resolve('output/tools/gitleaks-8.30.1/'+(process.platform==='win32'?'gitleaks.exe':'gitleaks'))
assert.ok(existsSync(binary),'Run the original pinned secret scanner first')
const report={time:new Date().toISOString(),exit_code:1,scope:'All current nonignored tracked/untracked public inputs, nested archives and byte-bound specific non-secret findings; private ignored configurations never mounted/read',results:[]}
const run=(label,command,args,options={})=>{
 const {expected=0,...spawnOptions}=options
 const r=spawnSync(command,args,{encoding:'utf8',timeout:180000,maxBuffer:2<<20,...spawnOptions})
 report.results.push({label,exit_code:r.status,expected_exit_code:expected})
 writeFileSync(resolve(directory,label+'.txt'),(r.stdout??'')+(r.stderr??''))
 return r
}
const scannerArgs=(label,config,ignore)=>['dir','.', '--config='+config,'--gitleaks-ignore-path='+ignore,'--redact=100','--no-banner','--max-archive-depth','6','--report-path='+resolve(directory,label+'.json')]
const upstreamConfig=resolve('.gitleaks.toml')
const scan=(label,cwd,ignore,expected=0)=>run(label,binary,scannerArgs(label,upstreamConfig,ignore),{cwd,expected})
const prefixConfig=resolve(directory,'project-prefix.toml'),prefixIgnore=resolve(directory,'project-prefix-ignore')
writeFileSync(prefixConfig,projectPrefixConfig);writeFileSync(prefixIgnore,'')
const prefixScan=(label,cwd,expected=0)=>run(label,binary,scannerArgs(label,prefixConfig,prefixIgnore),{cwd,expected})

function scanSnapshot(label,config,ignore){
 const started=performance.now()
 return new Promise(resolveResult=>{
  const options={cwd:source,encoding:'utf8',timeout:180000,maxBuffer:2<<20}
  execFile(binary,scannerArgs(label,config,ignore),options,(error,stdout,stderr)=>{
   resolveResult({label,exit_code:error ? error.code ?? null : 0,expected_exit_code:0,
    duration_ms:Math.round(performance.now()-started),stdout,stderr})
  })
 })
}

// Bound open files and wait for every operation in each group before reporting
// failure. Keep the input manifest in the original sorted path order.
async function mapFiles(files,operation){
 const results=[]
 for(let first=0;first<files.length;first+=8){
  const group=await Promise.allSettled(files.slice(first,first+8).map(operation))
  for(const result of group){
   if(result.status==='rejected')throw result.reason
   results.push(result.value)
  }
 }
 return results
}

try{
 const version=run('scanner-version',binary,['version']);assert.equal(version.status,0);assert.match(version.stdout,/8\.30\.1/)
 assert.equal(readFileSync('.gitleaks.toml','utf8'),'# Keep every upstream rule. Exceptions are only exact historical fingerprints.\n[extend]\nuseDefault = true\n')
 // Real scanner and real child process mutation. A replacement at the SAME
 // ignored file/line must fail the byte binding before any exemption is used.
 const fixture=resolve(directory,'selftest'),manifest='backend/internal/migrations/manifest.json'
 mkdirSync(dirname(resolve(fixture,manifest)),{recursive:true})
 const original=readFileSync(manifest),file=resolve(fixture,manifest)
 writeFileSync(file,original)
 const subset={...review,entries:review.entries.filter(e=>e.file===manifest)}
 const privateReview=resolve(directory,'selftest-review.json');writeFileSync(privateReview,JSON.stringify(subset))
 const ignore=resolve(directory,'selftest-ignore'),fingerprints=reviewedPublicFingerprints(subset,()=>readFileSync(file))
 writeFileSync(ignore,fingerprints.join('\n')+'\n')
 assert.equal(scan('selftest-reviewed-green',fixture,ignore).status,0)
 const fake=defaultScannerCanary(),lines=original.toString().split('\n'),line=subset.entries[0].line-1
 lines[line]=lines[line].replace(/"([a-f0-9]{64})"/,()=>JSON.stringify(fake))
 const changed=lines.join('\n')
 assert.notEqual(changed,original.toString());writeFileSync(file,changed)
 const args=['scripts/public-secret-review.mjs','--validate',privateReview,fixture]
 assert.equal(run('selftest-same-line-red',process.execPath,args,{expected:1}).status,1)
 writeFileSync(file,original)
 assert.equal(run('selftest-restored-green',process.execPath,args).status,0)
 const unknown=resolve(fixture,'new-credential.txt');writeFileSync(unknown,'OPENAI_API_KEY='+JSON.stringify(fake)+'\n')
 assert.equal(scan('selftest-new-credential-red',fixture,ignore,1).status,1)
 const stopword='sk-proj-'+randomBytes(24).toString('hex')+'geN-'+randomBytes(24).toString('hex')
 writeFileSync(unknown,'OPENAI_API_KEY='+JSON.stringify(stopword)+'\n')
 assert.equal(scan('selftest-prefix-default-gap',fixture,ignore).status,0)
 assert.equal(prefixScan('selftest-prefix-extra-red',fixture,1).status,1)
 const extraFindings=JSON.parse(readFileSync(resolve(directory,'selftest-prefix-extra-red.json')))
 assert.equal(extraFindings.length,1);assert.equal(extraFindings[0].RuleID,projectPrefixRuleId)
 unlinkSync(unknown)
 assert.equal(scan('selftest-scanner-restored-green',fixture,ignore).status,0)
 assert.equal(prefixScan('selftest-prefix-restored-green',fixture).status,0)
 report.synthetic_credential_removed=!existsSync(unknown)
 const snapshotStart=performance.now()
 const listed=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{encoding:'utf8',maxBuffer:64<<20}).split('\0').filter(Boolean)
 let linked=0,copied=0
 mkdirSync(source,{recursive:true,mode:0o700})
 const directories=new Map()
 const records=(await mapFiles([...new Set(listed)].sort(),async name=>{
  const from=resolve(root,name);assert.ok(from.startsWith(root+sep))
  let info
  try{info=await lstat(from)}catch(error){if(error.code==='ENOENT')return null;throw error}
  assert.ok(info.isFile()&&!info.isSymbolicLink(),'Only regular public inputs can be snapshotted')
  const target=resolve(source,name);assert.ok(target.startsWith(source+sep))
  const parent=dirname(target)
  if(!directories.has(parent))directories.set(parent,mkdir(parent,{recursive:true}))
  await directories.get(parent)
  try{await link(from,target);linked++}catch{await copyFile(from,target);copied++}
  const bytes=await readFile(target)
  return {path:name,bytes:bytes.length,sha256:hash(bytes)}
 })).filter(Boolean)
 assert.ok(!existsSync(resolve(source,'.env')),'Ignored local configuration must stay outside the public snapshot')
 const relocatedReview=JSON.parse(readFileSync(resolve(source,'reports/changes/github-delivery-20261203/rollback8-inputs/relocated-secret-review.json')))
 const accepted=[...reviewedPublicFingerprints(review,path=>readFileSync(resolve(source,path))),
  ...reviewedPublicFingerprints(relocatedReview,path=>readFileSync(resolve(source,path))),
  ...syntheticSeedFingerprints(path=>readFileSync(resolve(source,path)))]
 const effectiveIgnore=resolve(directory,'effective-ignore')
 writeFileSync(effectiveIgnore,readFileSync('.gitleaksignore','utf8')+'\n'+accepted.join('\n')+'\n')
 report.files=records.length;report.bytes=records.reduce((sum,row)=>sum+row.bytes,0);report.snapshot={linked,copied};report.specific_reviewed_findings=accepted.length
 report.snapshot_duration_ms=Math.round(performance.now()-snapshotStart)
 writeFileSync(resolve(directory,'inputs.json'),JSON.stringify(records,null,2)+'\n')
 const scans=await Promise.all([
  scanSnapshot('public-source',upstreamConfig,effectiveIgnore),
  scanSnapshot('public-source-project-prefix',prefixConfig,prefixIgnore),
 ])
 for(const {stdout,stderr,...result} of scans){
  report.results.push(result);writeFileSync(resolve(directory,result.label+'.txt'),stdout+stderr)
 }
 assert.equal(scans[0].exit_code,0,'Public source scan failed; raw redacted findings are retained')
 assert.equal(scans[1].exit_code,0,'Additional project-prefix scan failed; no prefix exceptions are allowed')
 const verifyStart=performance.now()
 await mapFiles(records,async row=>{
  assert.equal(hash(await readFile(resolve(source,row.path))),row.sha256,'Snapshot changed during scanning')
  assert.equal(hash(await readFile(resolve(root,row.path))),row.sha256,'Source changed during scanning')
 })
 report.verify_duration_ms=Math.round(performance.now()-verifyStart)
 report.exit_code=0
}catch(error){report.error=error.message;console.error(error.message)}finally{
 writeFileSync(resolve(directory,'results.json'),JSON.stringify(report,null,2)+'\n')
 writeFileSync('output/public-secret-scan/latest.json',JSON.stringify({directory,exit_code:report.exit_code})+'\n')
 console.log(JSON.stringify({directory,exit_code:report.exit_code,files:report.files,bytes:report.bytes}))
}
process.exitCode=report.exit_code
