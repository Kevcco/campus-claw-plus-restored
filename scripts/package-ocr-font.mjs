import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync, copyFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'

assert.equal(process.argv.length,2,'No alternate input, key or package options')
const root=resolve('output/ocr-font-package'), id='campus-font-'+randomBytes(6).toString('hex')
const directory=resolve(root,id), output=resolve(directory,'result'), publicDir=resolve(directory,'public')
assert.ok(directory.startsWith(root+sep));mkdirSync(output,{recursive:true});mkdirSync(publicDir)
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const profilePath=resolve('docs/contracts/ocr-v2/font-package.json'), script=resolve('scripts/ocr-sdk-build/package_font.py')
const profile=JSON.parse(readFileSync(profilePath)), input=resolve(profile.input_directory)
assert.equal(profile.status,'frozen-isolated-font-package');assert.equal(profile.runtime_activation,false)
assert.ok(input.startsWith(resolve('output/ocr-sdk-build/runs')+sep))
assert.equal(hash(input+'/libfreetype.so.6'),profile.library_sha256)
assert.equal(hash(input+'/font-LICENSE.txt'),profile.license_sha256)
const secret=resolve(directory,'ephemeral-signing.pem'), publicKey=resolve(publicDir,'campus-ocr-font-20261119.rsa.pub')
const report={run_id:id,scope:'Isolated local APK packaging only, not official Alpine, SDK or runtime acceptance',exit_code:1,
  sources:[profilePath,script].map(p=>({path:p,sha256:hash(p)})),steps:[]}
copyFileSync(profilePath,directory+'/profile.json');copyFileSync(script,directory+'/package_font.py')
function run(label,command,args,timeout=30000){
  const result=spawnSync(command,args,{encoding:'utf8',timeout,maxBuffer:1<<20})
  writeFileSync(directory+'/'+label+'.txt',(result.stdout??'')+(result.stderr??''))
  report.steps.push({label,exit_code:result.status});assert.equal(result.status,0,label+' failed')
  return result.stdout
}
try{
  run('openssl-version','openssl',['version'])
  run('generate-key','openssl',['genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:3072','-out',secret])
  run('derive-public-key','openssl',['pkey','-in',secret,'-pubout','-out',publicKey])
  report.public_key_sha256=hash(publicKey)
  run('package','docker',['run','--rm','--name',id,'--network','none','--read-only','--user','0:0',
    '--cap-drop','ALL','--security-opt','no-new-privileges','--memory',String(profile.resources.memory_bytes),
    '--memory-swap',String(profile.resources.memory_bytes),'--cpus','1','--pids-limit','32',
    '--tmpfs','/tmp:rw,noexec,nosuid,size=128m',
    '--mount',`type=bind,source=${input},target=/input,readonly`,
    '--mount',`type=bind,source=${secret},target=/signing/private.pem,readonly`,
    '--mount',`type=bind,source=${publicDir},target=/public,readonly`,
    '--mount',`type=bind,source=${profilePath},target=/profile.json,readonly`,
    '--mount',`type=bind,source=${script},target=/package_font.py,readonly`,
    '--mount',`type=bind,source=${output},target=/output`,
    '--entrypoint','python',profile.base_image,'-B','/package_font.py'],profile.resources.deadline_ms)
  report.result=JSON.parse(readFileSync(output+'/package-result.json'))
  assert.equal(report.result.artifact_sha256,hash(output+'/freetype-2.15.0-r0.apk'))
  assert.equal(report.result.profile_sha256,hash(profilePath))
  assert.equal(report.result.source_sha256,profile.source_sha256)
  assert.ok(report.result.untrusted_exit_code!==0 && report.result.tampered_exit_code!==0)
  for(const source of report.sources)assert.equal(hash(source.path),source.sha256)
  report.exit_code=0
}catch(error){report.error=error.name;process.exitCode=1}
finally{
  // This exact temporary signing file is owned by this run; no recursive cleanup.
  if(existsSync(secret))unlinkSync(secret)
  report.private_key_deleted=!existsSync(secret)
  const running=spawnSync('docker',['container','inspect','--format','{{.Name}}',id],{encoding:'utf8',timeout:10000})
  if(running.status===0){assert.equal(running.stdout.trim(),'/'+id);spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:10000})}
  writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify({run_id:id,exit_code:report.exit_code,private_key_deleted:report.private_key_deleted}))
}
