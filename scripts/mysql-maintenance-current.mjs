import {loadZstdSecurity} from './image-security-20261209.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

function loadPreviousMySQLMaintenance(read = path => readFileSync(path)) {
  const json = path => JSON.parse(read(path)), sha = bytes => createHash('sha256').update(bytes).digest('hex')
  const security = json('docs/contracts/mysql-security-maintenance-20261121.json')
  const filesystem = json('docs/contracts/mysql-runtime-filesystem-20261121.json')
  assert.equal(security.previous_contract.path, 'docs/contracts/mysql-security-maintenance-20261120.json')
  assert.equal(filesystem.previous_contract.path, 'docs/contracts/mysql-runtime-filesystem-20261120.json')
  const oldSecurity = json(security.previous_contract.path), oldFilesystem = json(filesystem.previous_contract.path)
  assert.equal(sha(read(security.previous_contract.path)), security.previous_contract.sha256)
  assert.equal(sha(read(filesystem.previous_contract.path)), filesystem.previous_contract.sha256)
  assert.equal(security.status, oldSecurity.status); assert.equal(filesystem.status, oldFilesystem.status)
  assert.equal(security.base, oldSecurity.base); assert.deepEqual(security.go, oldSecurity.go)
  assert.deepEqual(security.packages.slice(0, 5), oldSecurity.packages)
  assert.equal(security.packages.length, 6)
  const pkg = security.packages[5]
  assert.deepEqual(pkg, { name: 'libxml2', version: '2.9.13-18.el9_9.1', architecture: 'x86_64',
    url: 'https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libxml2-2.9.13-18.el9_9.1.x86_64.rpm',
    bytes: 775931, sha256: '865577de2da2d184bab0513f90f299e90290870ceaa5eabca274c1c074267248', advisory: 'ELSA-2026-98468' })
  assert.deepEqual(filesystem.runtime_config, oldFilesystem.runtime_config)
  assert.equal(filesystem.final_filesystem_layers, 1)
  assert.deepEqual(security.expected_inventory, filesystem.expected_inventory)
  assert.equal(filesystem.expected_inventory.identities, oldFilesystem.expected_inventory.identities)
  assert.equal(filesystem.expected_inventory.before_sha256, oldFilesystem.expected_inventory.after_sha256)
  assert.equal(filesystem.expected_inventory.after_sha256, '989ff3900641677c16b10d0e9561131af0e7b639edaf3b451f30abad81a48b0e')
  assert.deepEqual(filesystem.expected_inventory.allowed_changes, [{
    before: ['os-pkgs','oracle','libxml2','2.9.13','14.el9_8.5',null,'x86_64'],
    after: ['os-pkgs','oracle','libxml2','2.9.13','18.el9_9.1',null,'x86_64'],
  }])
  const transition = security.source_transition
  assert.equal(transition.path, 'deploy/identity/mysql/Dockerfile')
  assert.equal(transition.before_sha256, 'f626e7784031043eb6b1cfe76cc4a0c62b8740bff6500aba3df983af910ec9bd')
  assert.equal(transition.after_sha256, '906f960d0c4d2ad059d4cc2ca754e58db3a8c902e7bd7d95b02f4a0891a5c857')
  let baseline = read(transition.path).toString('utf8')
  assert.equal(sha(baseline), transition.after_sha256, 'Current signed six-RPM source must be exact')
  assert.equal(transition.replacements.length, 3)
  for (const change of [...transition.replacements].reverse()) {
    assert.equal(baseline.split(change.after).length, 2, 'Exact maintenance delta required')
    baseline = baseline.replace(change.after, change.before)
  }
  assert.equal(sha(baseline), transition.before_sha256, 'Original five-RPM source must remain byte-exact in projection')
  return { security, filesystem, baseline }
}

export function loadMySQLMaintenance(read=path=>readFileSync(path)){
 const supplied=read, patch=loadSqliteSecurity(supplied);read=p=>p===patch.source_transition.path?Buffer.from(patch.before):supplied(p)
 const json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex')
 const security=json('docs/contracts/mysql-security-maintenance-20261122-v2.json'),filesystem=json('docs/contracts/mysql-runtime-filesystem-20261122-v2.json')
 const oldSecurity=json(security.previous_contract.path),oldFilesystem=json(filesystem.previous_contract.path)
 assert.equal(sha(read(security.previous_contract.path)),security.previous_contract.sha256);assert.equal(sha(read(filesystem.previous_contract.path)),filesystem.previous_contract.sha256)
 assert.deepEqual(security.packages.slice(0,6),oldSecurity.packages);assert.equal(security.packages.length,10)

 assert.deepEqual(security.packages.slice(6),[{"name":"curl","version":"7.76.1-44.el9_9.1","architecture":"x86_64","url":"https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/curl-7.76.1-44.el9_9.1.x86_64.rpm","bytes":311669,"sha256":"23638b167b22d02f086de25c38a2d6d9ec4f0c436ff0e84976d115262c5f2e36","advisory":"ELSA-2026-100686"},{"name":"libcurl","version":"7.76.1-44.el9_9.1","architecture":"x86_64","url":"https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/libcurl-7.76.1-44.el9_9.1.x86_64.rpm","bytes":292854,"sha256":"037397cf7078fc04a24b3a5a5bbda620d82adaea68e8df203e6731fc44b40ba8","advisory":"ELSA-2026-100686"},{"name":"openssl","version":"3.5.9-1.0.1.el9_9","architecture":"x86_64","url":"https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/openssl-3.5.9-1.0.1.el9_9.x86_64.rpm","bytes":1724237,"sha256":"04ad86cd91eba58771ac488bb609a72ebb7888b512deedb60c12865fa42730e2","advisory":"ELSA-2026-98484","reason":"Exact companion packages required by libcurl openssl-libs >=1:3.5.9; dependency resolution remains enabled"},{"name":"openssl-libs","version":"3.5.9-1.0.1.el9_9","architecture":"x86_64","url":"https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/openssl-libs-3.5.9-1.0.1.el9_9.x86_64.rpm","bytes":2434068,"sha256":"f659af5819a46f3fe6ab23ed7b7c0a3429bd8727eb5847d939cc92753208f1cc","advisory":"ELSA-2026-98484","reason":"Exact companion packages required by libcurl openssl-libs >=1:3.5.9; dependency resolution remains enabled"}])
 assert.deepEqual(filesystem.runtime_config,oldFilesystem.runtime_config);assert.equal(filesystem.final_filesystem_layers,1);assert.deepEqual(security.expected_inventory,filesystem.expected_inventory)
 assert.equal(filesystem.expected_inventory.after_sha256,'1b4189e24f6115f814491db086a29f707594314bd85cd47731ddd8fcd1411a72');assert.equal(filesystem.expected_inventory.identities,120);assert.equal(filesystem.expected_inventory.before_sha256,oldFilesystem.expected_inventory.after_sha256)
 assert.deepEqual(filesystem.expected_inventory.allowed_changes,[{"before":["os-pkgs","oracle","curl","7.76.1","40.el9_8.9",null,"x86_64"],"after":["os-pkgs","oracle","curl","7.76.1","44.el9_9.1",null,"x86_64"]},{"before":["os-pkgs","oracle","libcurl","7.76.1","40.el9_8.9",null,"x86_64"],"after":["os-pkgs","oracle","libcurl","7.76.1","44.el9_9.1",null,"x86_64"]},{"before":["os-pkgs","oracle","openssl","3.5.8","2.0.1.el9_8",1,"x86_64"],"after":["os-pkgs","oracle","openssl","3.5.9","1.0.1.el9_9",1,"x86_64"]},{"before":["os-pkgs","oracle","openssl-libs","3.5.8","2.0.1.el9_8",1,"x86_64"],"after":["os-pkgs","oracle","openssl-libs","3.5.9","1.0.1.el9_9",1,"x86_64"]}])
 const transition=security.source_transition;let previous=read(transition.path).toString('utf8');assert.equal(sha(previous),transition.after_sha256)
 for(const change of [...transition.replacements].reverse()){assert.equal(previous.split(change.after).length,2);previous=previous.replace(change.after,change.before)}
 assert.equal(sha(previous),transition.before_sha256);assert.equal(sha(read(transition.snapshot)),transition.before_sha256)
 const old=loadPreviousMySQLMaintenance(p=>p===transition.path?Buffer.from(previous):read(p))
 return {security,filesystem,baseline:old.baseline,previous:old}
}

export function loadSqliteSecurity(read=path=>readFileSync(path)) {
 const supplied=read,zstd=loadZstdSecurity(supplied);read=p=>p===zstd.source_transition.path?Buffer.from(zstd.before):supplied(p)
 const sha=b=>createHash('sha256').update(b).digest('hex')
 const patch=JSON.parse(read('docs/contracts/mysql-sqlite-security-20261201.json'))
 assert.equal(patch.package.name,'sqlite-libs');assert.equal(patch.package.version,'3.34.1-12.el9_9')
 assert.equal(patch.package.sha256,'8ba774bbc930c441df492a80c894b37ed69729dcc6751ed096bfb5e434faddc9');assert.equal(patch.package.bytes,659660)
 assert.equal(patch.package.url,'https://yum.oracle.com/repo/OracleLinux/OL9/baseos/latest/x86_64/getPackage/sqlite-libs-3.34.1-12.el9_9.x86_64.rpm')
 assert.equal(patch.source_transition.path,'deploy/identity/mysql/Dockerfile')
 let before=read(patch.source_transition.path).toString('utf8')
 assert.equal(sha(before),patch.source_transition.after_sha256)
 for(const c of [...patch.source_transition.replacements].reverse()){assert.equal(before.split(c.after).length,2);before=before.replace(c.after,c.before)}
 assert.equal(sha(before),patch.source_transition.before_sha256)
 assert.equal(patch.expected_inventory.identities,120)
 assert.deepEqual(patch.expected_inventory.allowed_changes,[{before:['os-pkgs','oracle','sqlite-libs','3.34.1','11.el9_8',null,'x86_64'],after:['os-pkgs','oracle','sqlite-libs','3.34.1','12.el9_9',null,'x86_64']}])
 const rows=JSON.parse(read('docs/contracts/mysql-sqlite-inventory-20261201.json'))
 assert.equal(rows.length,120);assert.equal(sha(JSON.stringify(rows)),patch.expected_inventory.after_sha256)
 const projected=rows.map(r=>JSON.stringify(r)===JSON.stringify(patch.expected_inventory.allowed_changes[0].after)?patch.expected_inventory.allowed_changes[0].before:r)
 assert.equal(sha(JSON.stringify(projected)),patch.expected_inventory.before_sha256)
 assert.equal(patch.expected_inventory.before_sha256,'1b4189e24f6115f814491db086a29f707594314bd85cd47731ddd8fcd1411a72')
 return {...patch,before}
}
export function loadCurrentMySQLMaintenance(read=path=>readFileSync(path)) {
 const prior=loadMySQLMaintenance(read),patch=loadSqliteSecurity(read),zstd=loadZstdSecurity(read)
 assert.equal(patch.source_transition.before_sha256,prior.security.source_transition.after_sha256)
 return {...prior,security:{...prior.security,packages:[...prior.security.packages,patch.package,...zstd.packages],expected_inventory:zstd.expected_inventory},filesystem:{...prior.filesystem,expected_inventory:zstd.expected_inventory}}
}
