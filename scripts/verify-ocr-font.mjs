import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'

assert.equal(process.argv.length,2,'No alternate font package or trust roots')
const root=resolve('output/ocr-font-install'), id='campus-font-probe-'+randomBytes(6).toString('hex')
const directory=resolve(root,id),context=resolve(directory,'context'),packages=resolve(context,'packages'),tag=id+':candidate'
assert.ok(directory.startsWith(root+sep));mkdirSync(packages,{recursive:true})
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const profilePath='docs/contracts/ocr-v2/font-package.json',profile=JSON.parse(readFileSync(profilePath)),settings=profile.installation_probe
assert.equal(profile.status,'frozen-isolated-font-package');assert.equal(profile.runtime_activation,false)
const source=resolve(settings.package_directory)
assert.ok(source.startsWith(resolve('output/ocr-font-package')+sep))
const report={run_id:id,exit_code:1,scope:'Font-only signed installation probe, no SDK/application or default activation',steps:[],
  sources:[profilePath,...['probe_font.py','FontProbe.Dockerfile'].map(n=>'scripts/ocr-sdk-build/'+n)].map(path=>({path,sha256:hash(path)}))}
function run(label,command,args,timeout=30000){const r=spawnSync(command,args,{encoding:'utf8',timeout,maxBuffer:1<<20});
  writeFileSync(directory+'/'+label+'.txt',(r.stdout??'')+(r.stderr??''));report.steps.push({label,exit_code:r.status});assert.equal(r.status,0,label+' failed');return r.stdout}
try{
  for(const item of settings.official_inputs){const path=resolve(item.legacy_cache);assert.ok(path.startsWith(resolve('output')+sep));
    assert.equal(readFileSync(path).length,item.bytes);assert.equal(hash(path),item.sha256);copyFileSync(path,packages+'/'+item.file)}
  const local=source+'/result/freetype-2.15.0-r0.apk',key=source+'/public/campus-ocr-font-20261119.rsa.pub'
  assert.equal(hash(local),settings.package_sha256);assert.equal(hash(key),settings.public_key_sha256)
  copyFileSync(local,packages+'/freetype-2.15.0-r0.apk');copyFileSync(key,packages+'/campus-ocr-font-20261119.rsa.pub')
  copyFileSync(profilePath,context+'/profile.json');copyFileSync('scripts/ocr-sdk-build/probe_font.py',context+'/probe.py')
  copyFileSync('scripts/ocr-sdk-build/FontProbe.Dockerfile',context+'/Dockerfile')
  assert.deepEqual(readdirSync(context).sort(),['Dockerfile','packages','probe.py','profile.json'])
  run('build','docker',['build','-t',tag,context],120000)
  report.image_id=run('image-id','docker',['image','inspect','--format','{{.Id}}',tag]).trim()
  assert.match(report.image_id,/^sha256:[a-f0-9]{64}$/)
  const result=run('probe','docker',['run','--rm','--name',id,'--network','none','--read-only','--user','65532:65532',
    '--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32',report.image_id])
  report.result=JSON.parse(result);assert.equal(report.result.exit_code,0);assert.equal(report.result.library_sha256,profile.library_sha256)
  for(const item of report.sources)assert.equal(hash(item.path),item.sha256)
  report.exit_code=0
}catch(error){report.error=error.name;process.exitCode=1}
finally{
  const container=spawnSync('docker',['container','inspect','--format','{{.Name}}',id],{encoding:'utf8',timeout:10000})
  if(container.status===0){assert.equal(container.stdout.trim(),'/'+id);run('remove-container','docker',['rm','-f',id])}
  const image=spawnSync('docker',['image','inspect','--format','{{.Id}}',tag],{encoding:'utf8',timeout:10000})
  if(image.status===0){assert.match(image.stdout.trim(),/^sha256:[a-f0-9]{64}$/);run('remove-image','docker',['image','rm',tag])}
  writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify({run_id:id,exit_code:report.exit_code}))
}
