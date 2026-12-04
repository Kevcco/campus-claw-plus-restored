import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,readdirSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'

assert.equal(process.argv.length,2)
const name='campus-security-controls-'+randomBytes(6).toString('hex'),image=name+':rpms'
const output=resolve('output/security-package-controls/'+name);mkdirSync(output,{recursive:true})
const contract=JSON.parse(readFileSync('docs/contracts/mysql-security-maintenance-20261120.json'))
const sources=['scripts/verify-security-package-controls.mjs','scripts/application-image-report.mjs','scripts/application-image-report.test.mjs','scripts/toolchain.json','docs/contracts/mysql-security-maintenance-20261120.json','deploy/identity/mysql/Dockerfile']
const sha=b=>createHash('sha256').update(b).digest('hex'),before=sources.map(path=>({path,sha256:sha(readFileSync(path))})),results=[]
const docker=(args,input,timeout=30000)=>spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:2<<20})
function run(phase,args,expected=0,timeout=30000){const r=docker(args,undefined,timeout);const log=(r.stdout??'')+(r.stderr??'');writeFileSync(output+'/'+phase+'.txt',log);results.push({phase,exit_code:r.status,log_sha256:sha(Buffer.from(log))});assert.equal(r.status,expected,phase+' failed: '+output);return log}
const security=['--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m']
let code=1
try{
 run('build-actual-pinned-rpm-stage',['build','--target','security-rpms','--label','campus.security.control='+name,'-t',image,'deploy/identity/mysql'],0,180000)
 run('create-owned-copy-container',['create','--name',name+'-copy','--label','campus.security.control='+name,'--entrypoint','/bin/true',image])
 mkdirSync(output+'/packages');run('copy-only-public-rpms',['cp',name+'-copy:/security-rpms/.',output+'/packages'])
 assert.deepEqual(readdirSync(output+'/packages').sort(),contract.packages.map(p=>p.name+'.rpm').sort())
 for(const p of contract.packages){const raw=readFileSync(output+'/packages/'+p.name+'.rpm');assert.equal(raw.length,p.bytes);assert.equal(sha(raw),p.sha256)}
 const common=['run','--rm','--label','campus.security.control='+name,...security,'--mount','type=bind,source='+output+'/packages,target=/inputs,readonly','--entrypoint','sh',contract.base,'-ec']
 const good=run('real-five-signatures',common.concat('rpm -Kv /inputs/*.rpm'))
 assert.equal((good.match(/Signature, key ID 8d8b756f: OK/g)??[]).length,5);assert.ok(!/NOKEY|NOT OK|NOTTRUSTED/.test(good))
 const tamper=readFileSync(output+'/packages/libblkid.rpm');tamper[Math.floor(tamper.length/2)]^=1;writeFileSync(output+'/packages/tampered.rpm',tamper)
 assert.match(run('tampered-payload-red',common.concat('rpm -Kv /inputs/tampered.rpm'),1),/BAD|NOT OK/)
 assert.match(run('empty-trust-red',common.concat('mkdir /tmp/empty; rpm --dbpath /tmp/empty --initdb; rpm --dbpath /tmp/empty -Kv /inputs/libblkid.rpm'),1),/NOKEY/)
 mkdirSync(output+'/compiler')
 for(const file of ['application-image-report.mjs','application-image-report.test.mjs','toolchain.json'])copyFileSync('scripts/'+file,output+'/compiler/'+file)
 const path=output+'/compiler/application-image-report.mjs',original=readFileSync(path,'utf8'),guard=" && pkg.Version === 'v'+goVersion"
 assert.equal(original.split(guard).length,2)
 function compiler(phase,expected){const r=spawnSync(process.execPath,['--test',output+'/compiler/application-image-report.test.mjs'],{encoding:'utf8',timeout:10000,maxBuffer:1<<20});const log=(r.stdout??'')+(r.stderr??'');writeFileSync(output+'/'+phase+'.txt',log);results.push({phase,exit_code:r.status,log_sha256:sha(Buffer.from(log))});assert.equal(r.status,expected,phase);return log}
 assert.match(compiler('compiler-normal',0),/pass 3/)
 writeFileSync(path,original.replace(guard,''));assert.match(compiler('compiler-version-red',1),/Missing expected exception/)
 writeFileSync(path,original);assert.match(compiler('compiler-restored',0),/pass 3/)
 code=0
}finally{
 const listed=docker(['container','ls','-a','--filter','label=campus.security.control='+name,'--format','{{.ID}}'])
 assert.equal(listed.status,0)
 for(const id of listed.stdout.trim().split('\n').filter(Boolean)){
  const inspect=docker(['inspect',id]);assert.equal(inspect.status,0);assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels['campus.security.control'],name)
  assert.equal(docker(['rm','-f',id]).status,0)
 }
 const inspect=docker(['image','inspect',image]);if(inspect.status===0){assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels['campus.security.control'],name);assert.equal(docker(['image','rm',image]).status,0)}
 const unchanged=before.every(s=>sha(readFileSync(s.path))===s.sha256)
 writeFileSync(output+'/results.json',JSON.stringify({exit_code:code,scope:'fixed public signed RPMs and synthetic compiler-report failures only; no holder/model/private config',source_unchanged:unchanged,sources:before,results,cleanup:'exact owned labels and image tag removed'},null,2)+'\n');assert.ok(unchanged)
}
console.log('DO-SC-13:five real signed RPMs, tamper/empty trust and compiler red/restored controls passed. '+output)
