// Build preparation only. Downloads pinned public dependencies, never credentials.
import assert from'node:assert/strict'
import{mkdirSync,readFileSync,writeFileSync,existsSync,copyFileSync,renameSync}from'node:fs'
import{resolve,dirname,sep}from'node:path'
import{createHash}from'node:crypto'
const profile=JSON.parse(readFileSync('docs/contracts/ocr-v2/native-build.json')),root=resolve('output/ocr-native-build'),context=root+sep+'context'
const sha=b=>createHash('sha256').update(b).digest('hex')
assert.equal(profile.status,'frozen-native-payload-candidate');assert.equal(profile.runtime_activation,false);assert.equal(profile.build_packages.length,67)
function owned(path){const p=resolve(path);assert.ok(p.startsWith(root+sep));mkdirSync(dirname(p),{recursive:true});return p}
async function artifact(group,item){
 assert.match(item.file,/^[A-Za-z0-9+_.-]+$/);const cache=owned(root+sep+group+sep+item.file)
 const valid=()=>existsSync(cache)&&readFileSync(cache).length===item.bytes&&sha(readFileSync(cache))===item.sha256
 if(!valid()){
  let downloaded=false
  for(const url of item.urls){const u=new URL(url);assert.equal(u.protocol,'https:');assert.ok(['dl-cdn.alpinelinux.org','raw.githubusercontent.com','codeload.github.com','files.pythonhosted.org'].includes(u.hostname));assert.equal(u.username+u.password+u.search+u.hash,'')
   const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(180000)});if(response.status===404)continue;assert.equal(response.status,200)
   let length=0;const chunks=[];for await(const chunk of response.body){length+=chunk.length;assert.ok(length<=item.bytes);chunks.push(Buffer.from(chunk))}const bytes=Buffer.concat(chunks);assert.equal(bytes.length,item.bytes);assert.equal(sha(bytes),item.sha256);writeFileSync(cache+'.part',bytes);renameSync(cache+'.part',cache);downloaded=true;break
  }assert.ok(downloaded,'Pinned public artifact unavailable: '+item.file)
 }
 const dest=owned(context+sep+group+sep+item.file);copyFileSync(cache,dest)
}
for(const item of profile.build_packages){await artifact('apks',item);if(item.runtime)copyFileSync(root+sep+'apks'+sep+item.file,owned(context+sep+'runtime-apks'+sep+item.file))}
for(const item of profile.source_files)await artifact('sources',item)
for(const[path,digest]of Object.entries(profile.code_files)){const bytes=readFileSync('document-parser/'+path);assert.equal(sha(bytes),digest);writeFileSync(owned(context+sep+'code'+sep+path),bytes)}
copyFileSync('document-parser/OCRNative.Dockerfile',owned(context+sep+'Dockerfile'))
for(const[group,items]of [['build',profile.build_packages],['runtime',profile.build_packages.filter(p=>p.runtime)],['source',profile.source_files]])writeFileSync(owned(context+sep+group+'-sha256sums'),items.map(p=>p.sha256+'  '+p.file).join('\n')+'\n')
writeFileSync(owned(context+sep+'.dockerignore'),'**\n!Dockerfile\n!*sha256sums\n!apks/**\n!runtime-apks/**\n!sources/**\n!code/**\n')
console.log('Prepared signature/hash-pinned native payload context; no models called, credentials or default service activation')
