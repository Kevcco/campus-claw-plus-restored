import {loadOpenSSLSecurity,validateFrontendInventory} from './frontend-maintenance-current.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadMySQLMaintenance} from './mysql-maintenance-current.mjs'
import {loadFrontendMaintenance} from './frontend-maintenance-current.mjs'

test('DO-SC-13 frozen security maintenance retains exact Go compiler and signed Oracle package controls',()=>{
 const security=JSON.parse(readFileSync('docs/contracts/mysql-security-maintenance-20261120.json'))
 const filesystem=JSON.parse(readFileSync('docs/contracts/mysql-runtime-filesystem-20261120.json'))
 const toolchain=JSON.parse(readFileSync('scripts/toolchain.json'))
 assert.equal(toolchain.goVersion,'1.27.4');assert.equal(toolchain.goVersion,security.go.version);assert.equal(toolchain.goImage,security.go.image)
 for(const path of ['backend/Dockerfile','backend/Dockerfile.identity','deploy/identity/mysql/Dockerfile'])assert.equal(readFileSync(path,'utf8').split('\n')[0].split(' AS ')[0],'FROM '+toolchain.goImage)
 assert.deepEqual(security.packages.map(p=>p.name).sort(),['krb5-libs','libblkid','libmount','libsmartcols','libuuid'])
 const {baseline:source}=loadMySQLMaintenance()
 for(const p of security.packages){assert.ok(source.includes('ADD --checksum=sha256:'+p.sha256+' '+p.url+' /security-rpms/'+p.name+'.rpm'));assert.match(p.sha256,/^[0-9a-f]{64}$/);assert.ok(p.bytes>0)}
 assert.ok(source.includes("rpm -Kv /security-rpms/*.rpm"))
 assert.ok(source.includes("'NOKEY|NOT OK|NOTTRUSTED'"))
 assert.ok(source.includes("'Signature, key ID 8d8b756f: OK' /tmp/campus-rpm-signatures)\" = 5"))
 assert.ok(source.includes('rpm -Uvh /security-rpms/*.rpm'))
 assert.ok(source.includes('RUN --network=none --mount=type=bind,from=security-rpms'))
 assert.ok(!source.includes('--nodeps')&&!source.includes('--force'))
 assert.ok(source.includes('COPY --from=runtime / /'))
 assert.equal(filesystem.expected_inventory.identities,120);assert.equal(filesystem.expected_inventory.allowed_changes.length,6)
 assert.deepEqual(filesystem.runtime_config,JSON.parse(readFileSync('docs/contracts/mysql-runtime-filesystem.json')).runtime_config)
 assert.equal(filesystem.final_filesystem_layers,1)
 const nginx=JSON.parse(readFileSync('docs/contracts/nginx-security-20261120.json'))
 assert.equal(toolchain.nginxVersion,'1.30.7');assert.equal(toolchain.nginxVersion,nginx.version);assert.equal(toolchain.nginxImage,nginx.image)
 assert.ok(readFileSync('frontend/Dockerfile','utf8').includes('FROM '+nginx.image))
})

test('DO-SC-13 exact libxml2 increment retains all original packages, signatures and complete inventory',()=>{
 const current=loadMySQLMaintenance()
 assert.equal(current.previous.security.packages.length,6);assert.equal(current.security.packages.length,10)
 assert.equal(current.filesystem.expected_inventory.identities,120)
 for(const mutate of [
  (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('rpm -Kv','true # rpm -Kv')):b,
  (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('8d8b756f: OK','invalid: OK')):b,
  (p,b)=>p.endsWith('mysql-security-maintenance-20261121.json')?Buffer.from(b.toString().replace('775931','775932')):b,
  (p,b)=>p.endsWith('mysql-runtime-filesystem-20261121.json')?Buffer.from(b.toString().replace('"identities": 120','"identities": 119')):b,
 ])assert.throws(()=>loadMySQLMaintenance(p=>mutate(p,readFileSync(p))))
})

test('DO-SC-13 frontend libxml2 fix retains Nginx, trusted offline APK, libxslt and all 71 identities',()=>{
 loadFrontendMaintenance()
 for(const mutate of [
  (p,b)=>p==='frontend/Dockerfile'?Buffer.from(b.toString().replace('ARG CAMPUS_LEARNING_UI=0','ARG CAMPUS_LEARNING_UI=1')):b,
  (p,b)=>p==='frontend/Dockerfile'?Buffer.from(b.toString().replace('apk add --no-network','apk add --allow-untrusted')):b,
  (p,b)=>p==='frontend/Dockerfile'?Buffer.from(b.toString().replace('libxml2=2.13.9-r5','libxml2=2.13.9-r3')):b,
  (p,b)=>p.endsWith('frontend-libxml-security-20261121.json')?Buffer.from(b.toString().replace('2.13.9-r3','2.13.9-r2')):b,
  (p,b)=>p.endsWith('frontend-libxml-security-20261127.json')?Buffer.from(b.toString().replace('495894','495893')):b,
  (p,b)=>p.endsWith('frontend-libxml-security-20261121.json')?Buffer.from(b.toString().replace('"identities": 71','"identities": 70')):b,
 ])assert.throws(()=>loadFrontendMaintenance(p=>mutate(p,readFileSync(p))))
})

test('DO-SC-13 exact two signed curl RPM increment preserves all six previous packages and all120 identities',()=>{
 const current=loadMySQLMaintenance();assert.deepEqual(current.security.packages.slice(0,6),current.previous.security.packages);assert.equal(current.filesystem.expected_inventory.allowed_changes.length,4)
 for(const mutate of [
 (p,b)=>p.endsWith('mysql-security-maintenance-20261122-v2.json')?Buffer.from(b.toString().replace('311669','311670')):b,
 (p,b)=>p.endsWith('mysql-runtime-filesystem-20261122-v2.json')?Buffer.from(b.toString().replace('"identities": 120','"identities": 119')):b,
 (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('= 13','= 6')):b,
 (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('7.76.1-44.el9_9.1','7.76.1-40.el9_8.9')):b,
 ])assert.throws(()=>loadMySQLMaintenance(p=>mutate(p,readFileSync(p))))
})

test('PMC frontend OpenSSL patch preserves all 71 identities and rejects rollback or unrelated drift',()=>{
 loadOpenSSLSecurity()
 const rows=JSON.parse(readFileSync('docs/contracts/frontend-system-inventory-20261202.json'))
 const original=structuredClone(rows)
 rows.find(row=>row[2]==='xz-libs')[3]='5.8.5-r0'
 const report=xs=>({Results:[{Class:'os-pkgs',Type:'alpine',Packages:xs.map(r=>({Name:r[2],Version:r[3],Release:r[4],Epoch:r[5],Arch:r[6]}))}]})
 validateFrontendInventory(report(rows))
 assert.throws(()=>validateFrontendInventory(report(original)))
 validateFrontendInventory(report(original),{historical:true})
 assert.throws(()=>validateFrontendInventory(report(rows),{historical:true}))
 for(const mutate of [r=>r.pop(),r=>r.push(r[0]),r=>r.find(x=>x[2]==='libssl3')[3]='3.5.9-r0',r=>r.find(x=>x[2]==='zlib')[3]='other']){
  const bad=structuredClone(rows);mutate(bad);assert.throws(()=>validateFrontendInventory(report(bad)))
 }
 assert.throws(()=>loadOpenSSLSecurity(p=>p==='frontend/Dockerfile'?Buffer.from(readFileSync(p,'utf8').replace('libcrypto3=3.5.10-r0','libcrypto3=3.5.9-r0')):readFileSync(p)))
})

 test('PMC signed SQLite security update rejects signature bypass, rollback and package loss',async()=>{
 const {loadCurrentMySQLMaintenance}=await import('./mysql-maintenance-current.mjs')
 const current=loadCurrentMySQLMaintenance();assert.equal(current.security.packages.length,13);assert.equal(current.filesystem.expected_inventory.identities,120)
 for(const mutate of [
 (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('rpm -Kv','true # rpm -Kv')):b,
 (p,b)=>p.endsWith('Dockerfile')?Buffer.from(b.toString().replace('12.el9_9','11.el9_8')):b,
 (p,b)=>p.endsWith('mysql-sqlite-security-20261201.json')?Buffer.from(b.toString().replace('659660','659661')):b,
 (p,b)=>p.endsWith('mysql-sqlite-inventory-20261201.json')?Buffer.from(JSON.stringify(JSON.parse(b).slice(1))):b,
 ])assert.throws(()=>loadCurrentMySQLMaintenance(p=>mutate(p,readFileSync(p))))
 })

// DO-SC-13: rollback, trust bypass, missing package and source drift must fail closed.
test('DO-SC-13 December image patches reject rollback, trust bypass and unrelated source drift',async()=>{
 const {loadZstdSecurity,loadPythonSqliteSecurity}=await import('./image-security-20261209.mjs')
 loadZstdSecurity();loadPythonSqliteSecurity()
 for(const [path,from,to] of [
  ['deploy/identity/mysql/Dockerfile','1.5.5-1.el9_9.1','1.5.5-1.el9'],
  ['deploy/identity/mysql/Dockerfile','rpm -Kv','true # rpm -Kv'],
  ['deploy/identity/mysql/Dockerfile','campus-rpm-signatures)" = 13','campus-rpm-signatures)" = 11'],
  ['document-parser/Dockerfile','--no-network --no-cache','--allow-untrusted --no-cache'],
  ['model-service/Dockerfile','sqlite-libs=3.54.1-r0','sqlite-libs=3.53.4-r0'],
  ['model-service/Dockerfile','USER 65532:65532','USER root'],
 ]) {
  const original=readFileSync(path,'utf8');assert.ok(original.includes(from))
  const read=p=>p===path?Buffer.from(original.replace(from,to)):readFileSync(p)
  assert.throws(()=>path.startsWith('deploy/')?loadZstdSecurity(read):loadPythonSqliteSecurity(read))
 }
})

test('DO-SC-13 historical projections bind exact new contexts and reject unrelated drift',async()=>{
 const {readBeforeImageSecurity}=await import('./image-security-20261209.mjs')
 for(const path of ['compose.yaml','deploy/service-batches.json','deploy/identity/mysql/Dockerfile','model-service/Dockerfile','document-parser/Dockerfile']) {
   const previous=readBeforeImageSecurity(path)
   assert.notDeepEqual(previous,readFileSync(path))
   assert.throws(()=>readBeforeImageSecurity(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('changed')]):readFileSync(p)),/Changed image-security candidate/)
 }
})
