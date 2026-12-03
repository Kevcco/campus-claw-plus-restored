import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, sep } from 'node:path'

const json = path => JSON.parse(readFileSync(path))
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')

export function validateSourceService(config, host, mounts, probe, profile, network) {
  assert.equal(config.User, '65532:65532')
  assert.equal(config.WorkingDir, '/app')
  assert.equal(host.NetworkMode, network)
  assert.equal(host.ReadonlyRootfs, true)
  assert.equal(host.Memory, 536870912)
  assert.equal(host.MemorySwap, 536870912)
  assert.equal(host.NanoCpus, 1e9)
  assert.equal(host.PidsLimit, 32)
  assert.deepEqual(host.CapDrop, ['ALL'])
  assert.deepEqual(host.SecurityOpt, ['no-new-privileges'])
  assert.equal(host.Binds, null)
  assert.deepEqual(mounts, [])
  assert.deepEqual(host.PortBindings, {})
  assert.deepEqual(host.Tmpfs, { '/tmp': 'rw,noexec,nosuid,size=64m' })
  assert.equal(probe.exit_code, 0)
  assert.equal(probe.uid, 65532)
  assert.equal(probe.sdk_sha256, profile.sdk_library_sha256)
  assert.equal(probe.sdk_version, profile.sdk_version)
  assert.equal(probe.freetype_version, profile.font_version)
  assert.equal(probe.wrapper_version, '5.15.2')
  assert.equal(probe.code_files, Object.keys(profile.code_files).length)
  assert.equal(probe.native_payload_files, Object.keys(profile.native_payload).length)
}

export function loadSourcePipeline(image) {
  const contract = json('docs/contracts/ocr-v2/source-pipeline.json')
  assert.equal(contract.status, 'frozen-source-pipeline-candidate')
  assert.equal(contract.runtime_activation, false)
  assert.equal(image, contract.image_id)
  assert.equal(sha(contract.runtime_profile), contract.runtime_profile_sha256)
  assert.equal(sha(contract.listener), contract.listener_sha256)
  const profile = json(contract.runtime_profile)
  assert.equal(Object.keys(profile.code_files).length, 12)
  assert.equal(Object.keys(profile.native_payload).length, 33)
  for (const [path, hash] of Object.entries(profile.code_files)) {
    assert.equal(sha('document-parser/' + path), hash, 'Image-owned recognition source drift')
  }
  function ownedResult(pointer, root) {
    const latest = json(pointer)
    assert.equal(latest.exit_code, 0)
    const directory = resolve(latest.directory)
    assert.ok(directory.startsWith(resolve(root) + sep))
    return { directory, result: json(directory + '/results.json') }
  }
  const producer = ownedResult('output/ocr-source-runtime/latest.json', 'output/ocr-source-runtime/runs')
  assert.equal(producer.result.exit_code, 0)
  assert.equal(producer.result.image_id, image)
  assert.equal(producer.result.container_cleanup, true)
  for (const file of producer.result.sources) assert.equal(sha(file.path), file.sha256)
  assert.equal(producer.result.probe.sdk_sha256, profile.sdk_library_sha256)
  const audit = ownedResult('output/ocr-native-audit/latest.json', 'output/ocr-native-audit')
  assert.equal(audit.result.image_id, image)
  assert.equal(audit.result.exit_code, 0)
  assert.equal(audit.result.cleanup, true)
  assert.equal(audit.result.HIGH, 0)
  assert.equal(audit.result.CRITICAL, 0)
  assert.equal(audit.result.os_packages, 54)
  assert.equal(sha(audit.directory + '/native.json'), audit.result.raw_sha256)
  const now = Date.now()
  assert.ok(Date.parse(audit.result.database.UpdatedAt) <= now)
  assert.ok(Date.parse(audit.result.database.NextUpdate) > now, 'Refresh exact candidate vulnerability scan')
  return { profile, listener: readFileSync(contract.listener, 'utf8'), evidence: {
    contract_sha256: sha('docs/contracts/ocr-v2/source-pipeline.json'),
    runtime_profile_sha256: sha(contract.runtime_profile),
    producer_sha256: sha(producer.directory + '/results.json'),
    audit_sha256: sha(audit.directory + '/results.json'),
    audit_database: audit.result.database,
    recognition_code: profile.code_files,
    listener_sha256: contract.listener_sha256
  } }
}
