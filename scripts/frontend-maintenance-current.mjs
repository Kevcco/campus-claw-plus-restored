import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const currentDockerfileHash = '4f91de315af8ba0c0d21ca4faa2f56074d311fa801fd797d357d286bea6ed3d4'
const learningBuild = 'ARG CAMPUS_LEARNING_UI=0\nRUN CAMPUS_LEARNING_UI="$CAMPUS_LEARNING_UI" npm run build\n'

export function loadSystemSecurity(read = path => readFileSync(path)) {
 const patch=JSON.parse(read('docs/contracts/frontend-system-security-20261202.json'))
 assert.equal(patch.source_before,'libcrypto3=3.5.9-r2 libssl3=3.5.9-r2')
 assert.equal(patch.source_after,'libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32')
 const xz=JSON.parse(read('docs/contracts/frontend-xz-maintenance-20261208.json'))
 const live=read('frontend/Dockerfile').toString('utf8')
 assert.equal(sha(live),xz.source_after_sha256)
 assert.equal(live.split(' xz-libs=5.8.5-r0').length,2)
 const current=live.replace(' xz-libs=5.8.5-r0','')
 assert.equal(sha(current),xz.source_before_sha256)
 assert.equal(sha(current),patch.source_after_sha256)
 assert.equal(current.split(patch.source_after).length,2)
 const before=current.replace(patch.source_after,patch.source_before)
 assert.equal(sha(before),patch.source_before_sha256)
 assert.equal(patch.source_before_sha256,'f4c3999d0491f8b311016519824e4beb59533ae004de9ae0ff53f783ba95598b')
 assert.deepEqual(patch.allowed_changes.map(c=>c.after[2]).sort(),['busybox','busybox-binsh','libcrypto3','libssl3','ssl_client'])
 for(const c of patch.allowed_changes){assert.equal(c.after[3],c.after[2].startsWith('lib')?'3.5.10-r0':'1.37.0-r32');assert.deepEqual(c.before.map((v,i)=>i===3?null:v),c.after.map((v,i)=>i===3?null:v))}
 return {...patch,before}
}

export function loadOpenSSLSecurity(read = path => readFileSync(path)) {
  const security=JSON.parse(read('docs/contracts/frontend-openssl-security-20261201.json'))
  assert.equal(security.previous_contract,'docs/contracts/frontend-libxml-security-20261127.json')
  assert.equal(sha(read(security.previous_contract)),security.previous_contract_sha256)
  assert.equal(security.source_before_sha256,'29ebd021428a15a843b46402236c174324e2a6f2b67149b55bf6a8ed274c350b')
  assert.equal(security.source_before,'RUN apk add --no-cache --upgrade libxslt=1.1.43-r4')
  assert.equal(security.source_after,security.source_before+' libcrypto3=3.5.9-r2 libssl3=3.5.9-r2')
  assert.equal(security.inventory_count,71)
  assert.deepEqual(security.allowed_changes.map(c=>c.after[2]),['libcrypto3','libssl3'])
  for(const change of security.allowed_changes){
    assert.deepEqual(change.before,['os-pkgs','alpine',change.after[2],'3.5.9-r0',null,null,'x86_64'])
    assert.deepEqual(change.after,['os-pkgs','alpine',change.before[2],'3.5.9-r2',null,null,'x86_64'])
  }
  const current=loadSystemSecurity(read).before
  assert.equal(sha(current),security.source_after_sha256)
  assert.equal(current.split(security.source_after).length,2)
  const before=current.replace(security.source_after,security.source_before)
  assert.equal(sha(before),security.source_before_sha256)
  return {...security,before}
}

export function loadCurrentFrontendSecurity(read = path => readFileSync(path)) {
  const patch=JSON.parse(read('docs/contracts/frontend-libxml-security-20261127.json'))
  assert.equal(patch.previous_contract,'docs/contracts/frontend-libxml-security-20261121.json')
  assert.equal(sha(read(patch.previous_contract)),patch.previous_contract_sha256)
  assert.equal(patch.version,'2.13.9-r5');assert.equal(patch.previous_version,'2.13.9-r3')
  assert.equal(patch.url,'https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/libxml2-2.13.9-r5.apk')
  assert.equal(patch.sha256,'b7d56295eab909875e724992b53ccc242fa792b40d682f303595f958a97b0224')
  assert.equal(patch.bytes,495894);assert.equal(patch.inventory_count,71)
  assert.equal(patch.inventory_sha256,'e22a02dae0ea44e88e5f4872cb09ff16c61b8918618ebc12b863804a372e586e')
  assert.equal(patch.source_before_sha256,currentDockerfileHash)
  assert.equal(patch.source_after_sha256,'29ebd021428a15a843b46402236c174324e2a6f2b67149b55bf6a8ed274c350b')
  assert.equal(sha(loadOpenSSLSecurity(read).before),patch.source_after_sha256)
  return patch
}

function beforeLearningBuild(read) {
  const patch=loadCurrentFrontendSecurity(read)
  const old=JSON.parse(read(patch.previous_contract)).package
  let source = loadOpenSSLSecurity(read).before
  assert.equal(source.split(patch.sha256).length,2);assert.equal(source.split(patch.version).length,3)
  source=source.replace(patch.sha256,old.sha256).replaceAll(patch.version,old.version)
  assert.equal(sha(source), currentDockerfileHash, 'Frontend build differs from the opt-in learning candidate')
  assert.equal(source.split(learningBuild).length, 2)
  return source.replace(learningBuild, 'RUN npm run build\n')
}

export function loadFrontendMaintenance(read = path => readFileSync(path)) {
  const profile = JSON.parse(read('docs/contracts/frontend-libxml-security-20261121.json'))
  assert.equal(profile.status, 'owner-frozen-frontend-libxml-maintenance')
  assert.equal(profile.previous_contract.path, 'docs/contracts/nginx-security-20261120.json')
  assert.equal(sha(read(profile.previous_contract.path)), profile.previous_contract.sha256)
  const old = JSON.parse(read(profile.previous_contract.path))
  assert.equal(profile.nginx_image, old.image); assert.equal(profile.nginx_version, old.version)
  assert.equal(profile.package.name, 'libxml2'); assert.equal(profile.package.version, '2.13.9-r3')
  assert.equal(profile.package.url, 'https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/libxml2-2.13.9-r3.apk')
  assert.equal(profile.package.sha256, '8b37229c4761cf0eef5089045283526ef43bf335073050515010d34a313186ed')
  assert.equal(profile.package.bytes, 495394)
  assert.deepEqual(profile.package.signature_members, ['.SIGN.RSA.alpine-devel@lists.alpinelinux.org-6165ee59.rsa.pub'])
  assert.equal(profile.expected_inventory.identities, 71)
  assert.equal(profile.expected_inventory.before_sha256, '8ff01b23b52f4ba3137b5845757c73fb3fdba11155b549984d82147995d2f111')
  assert.equal(profile.expected_inventory.after_sha256, 'd2e31e4c08ae5a83fe356ea21e6ea2a3bdb495fdda655cebab3997e56aacda0e')
  assert.deepEqual(profile.expected_inventory.allowed_changes, [{
    before: ['os-pkgs','alpine','libxml2','2.13.9-r2',null,null,'x86_64'],
    after: ['os-pkgs','alpine','libxml2','2.13.9-r3',null,null,'x86_64'],
  }])
  const transition = profile.source_transition
  assert.equal(transition.path, 'frontend/Dockerfile')
  assert.equal(transition.before_sha256, '79bb30a19090624b882732fc7defc18b8cf08703ef47836d46d30625c572a90f')
  assert.equal(transition.after_sha256, 'fe39099242bc5ab2c5d6983f11dfe37fc4b7288f78c348e50333633077c8838a')
  let baseline = beforeLearningBuild(read)
  assert.equal(sha(baseline), transition.after_sha256)
  assert.equal(transition.replacements.length, 2)
  for (const change of [...transition.replacements].reverse()) {
    assert.equal(baseline.split(change.after).length, 2)
    baseline = baseline.replace(change.after, change.before)
  }
  assert.equal(sha(baseline), transition.before_sha256)
  return profile
}

export function validateFrontendInventory(report, { historical = false } = {}) {
  loadFrontendMaintenance()
  const profile = loadCurrentFrontendSecurity()
  const identities = report.Results.flatMap(result => (result.Packages ?? []).map(pkg => [result.Class ?? null, result.Type ?? null,
    pkg.Name, pkg.Version ?? null, pkg.Release ?? null, pkg.Epoch ?? null, pkg.Arch ?? null]))
    .sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0)
  const system=loadSystemSecurity()
  if (!historical) {
    const xz=JSON.parse(readFileSync('docs/contracts/frontend-xz-maintenance-20261208.json'))
    assert.equal(xz.before,'5.8.4-r0')
    assert.equal(xz.after,'5.8.5-r0')
    assert.equal(xz.inventory_count,71)
    assert.equal(identities.length,xz.inventory_count)
    assert.equal(sha(JSON.stringify(identities)),xz.inventory_sha256,'Exact xz maintenance inventory required')
    const xzPackage=identities.find(row=>row[2]==='xz-libs')
    assert.equal(xzPackage?.[3],xz.after)
    xzPackage[3]=xz.before
  }
  assert.equal(identities.length,system.inventory_count)
  assert.equal(sha(JSON.stringify(identities)),system.inventory_sha256,'Exact patched system inventory required')
  for(const c of system.allowed_changes){const i=identities.findIndex(row=>JSON.stringify(row)===JSON.stringify(c.after));assert.ok(i>=0);identities[i]=c.before}
  const security=loadOpenSSLSecurity()
  assert.equal(identities.length,security.inventory_count)
  assert.equal(sha(JSON.stringify(identities)),security.inventory_sha256,'Exact secured frontend inventory required')
  for(const change of security.allowed_changes){
    const index=identities.findIndex(row=>JSON.stringify(row)===JSON.stringify(change.after))
    assert.ok(index>=0,'Required OpenSSL security release missing')
    identities[index]=change.before
  }
  assert.equal(identities.length, profile.inventory_count)
  assert.equal(createHash('sha256').update(JSON.stringify(identities)).digest('hex'), profile.inventory_sha256,
    'Only frozen libxml2 release may change; all package identities remain present')
}

export function historicalFrontendSource() {
  const profile=loadFrontendMaintenance()
  let baseline=beforeLearningBuild(readFileSync)
  for(const change of [...profile.source_transition.replacements].reverse())baseline=baseline.replace(change.after,change.before)
  return baseline
}
