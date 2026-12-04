import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { currentServices } from './service-batches.mjs'

const path = 'deploy/classroom-service-batch.json'
const base = 'deploy/service-batches.json'
const authorization = 'docs/contracts/local-development-scope.json'
const overlayFiles = ['compose.assistant.yaml', 'compose.classroom-tools.yaml', 'compose.audited-classroom.yaml']
const admission = {
  dependencies: 'docs/contracts/change-dependencies.md',
  g2: 'reports/changes/00/main-integration-2026-11-05.md',
  g3: 'reports/changes/10/A/g3-verification-2026-11-07.json',
}
const runtimeReceipt = 'reports/changes/10/B/classroom-credential-boundary-20261124.json'
const assistantContract = 'docs/contracts/assistant-v1/openapi.json'
const skillsContract = 'docs/contracts/assistant-v1/learning-skills.md'
const gradesContract = 'docs/contracts/grade-review-v1/openapi.json'
const toolContract = 'docs/contracts/classroom-mcp-v1/README.md'
const gradeResult = 'docs/contracts/schemas/GradeResult.schema.json'
const requirements = {
  '05': { requirement: 'AGE-01', services: ['admin', 'backend', 'mysql', 'model-gateway'],
    dependencies: ['01', '07B'], contracts: ['docs/contracts/assignment-grading-v1/rubric.schema.json', gradeResult] },
  '07A': { requirement: 'MA-01', services: ['admin', 'backend', 'mysql', 'model-gateway'],
    dependencies: ['01', '04'], contracts: [assistantContract, 'docs/contracts/assistant-v1/deepseek-flash.profile.json'] },
  '07B': { requirement: 'TS-01', services: ['backend', 'model-gateway'],
    dependencies: ['07A'], contracts: [skillsContract, 'docs/contracts/schemas/SkillInput.schema.json', gradeResult] },
  '03/07C': { requirement: 'CT-01', services: ['backend', 'mcp'],
    dependencies: ['07A', '07B'], contracts: [toolContract] },
  '08': { requirement: 'GR-01', services: ['admin', 'backend', 'mysql'],
    dependencies: ['05', '07B'], contracts: [gradesContract, gradeResult] },
  '09': { requirement: 'LP-01', services: ['frontend', 'backend'],
    dependencies: ['02', '06', '07A', '07B', '03/07C', '08'],
    contracts: [assistantContract, skillsContract, gradesContract, toolContract] },
}
const configNames = [
  'ASSISTANT_GATEWAY_CONTEXT', 'ASSISTANT_PRIVATE_DIR', 'GENERATION_API_KEY',
  'GENERATION_APPROVED_PROFILE_SHA256', 'MCP_PRIVATE_DIR', 'MCP_ENABLED_CLASS_ID',
  'MCP_NETWORK_SUBNET', 'MCP_SERVICE_IP', 'MCP_TOKEN',
]

function validateRecordedRuntime(read, services) {
  const receipt = JSON.parse(read(runtimeReceipt))
  assert.equal(receipt.exit_code, 0)
  assert.equal(receipt.scenario, 'DO-SC-13')
  assert.equal(receipt.real_model_calls, 0)
  assert.deepEqual(Object.keys(receipt.runtime_images).sort(), services)
  const freshlyScanned = Object.entries(receipt.scanned_this_run).map(([role, scan]) => {
    assert.equal(scan.high_critical, 0)
    return { ...scan, role }
  })
  const artifacts = [...freshlyScanned, ...receipt.retained_by_digest]
  assert.deepEqual(artifacts.map(entry => entry.role).sort(), services)
  for (const { role, image_id, report_sha256 } of artifacts) {
    assert.match(image_id, /^sha256:[a-f0-9]{64}$/)
    assert.match(report_sha256, /^[a-f0-9]{64}$/)
    assert.equal(receipt.runtime_images[role], image_id, 'Scan must match the dated classroom runtime image')
  }
}

export function validateClassroomServiceBatch(read = file => readFileSync(file, 'utf8')) {
  const source = read(path)
  const batch = JSON.parse(source)
  assert.equal(batch.version, 1)
  assert.equal(batch.status, 'local-candidate')
  assert.equal(batch.authorization, authorization)
  assert.equal(JSON.parse(read(authorization)).status, 'owner-frozen-user-local-scope')
  assert.equal(batch.base, base)
  assert.deepEqual(batch.admission, admission)
  const upstream = read(admission.dependencies)
  assert.match(upstream, /本机范围合同/)
  assert.match(read(admission.g2), /completed\/success/)
  const g3 = JSON.parse(read(admission.g3))
  assert.equal(g3.pr9.merged, true)
  assert.equal(g3.main.protected, true)
  assert.deepEqual(g3.main.protection.required_status_checks.contexts, ['check'])
  assert.equal(g3.main.sha, g3.pr9.merge_commit_sha)
  assert.equal(g3.main_ci.head_sha, g3.pr9.merge_commit_sha)
  assert.equal(g3.main_ci.conclusion, 'success')
  assert.equal(batch.local_runtime_receipt, runtimeReceipt)
  const previous = JSON.parse(read(base))
  assert.equal(batch.probe_timeout_ms, 3000)
  assert.equal(batch.deployment_wait_ms, 120000)
  assert.equal(batch.probe_timeout_ms, previous.probe_timeout_ms)
  assert.equal(batch.deployment_wait_ms, previous.deployment_wait_ms)
  assert.deepEqual(previous.services.map(service => service.name).sort(), currentServices)
  const services = [...currentServices, 'mcp'].sort()
  validateRecordedRuntime(read, services)
  assert.deepEqual(batch.changes.map(change => change.id).sort(), Object.keys(requirements).sort())
  for (const change of batch.changes) {
    const expected = requirements[change.id]
    assert.deepEqual(change.services, expected.services)
    assert.deepEqual(change.depends_on, expected.dependencies)
    assert.deepEqual(change.contracts, expected.contracts)
    for (const contract of change.contracts) assert.ok(read(contract).trim(), 'Missing classroom contract: ' + contract)
    assert.match(change.spec, /^openspec\/changes\/[a-z0-9-]+\/specs\/[a-z0-9-]+\/spec\.md$/)
    assert.ok(read(change.spec).split(/\r?\n/).some(line => line.startsWith('### Requirement: ' + expected.requirement + ' ')))
  }
  assert.deepEqual(batch.private_configuration, Object.fromEntries(configNames.map(name => [name, ''])))
  for (const line of read('.env.example').split(/\r?\n/)) {
    assert.ok(!configNames.includes(line.split('=')[0]), 'Classroom settings belong to the optional batch')
  }
  assert.deepEqual(batch.overlays, overlayFiles)
  const [assistant, tools, audited] = overlayFiles.map(file => parse(read(file)))
  assert.deepEqual(Object.keys(assistant.services).sort(), ['backend', 'model-gateway'])
  assert.deepEqual(Object.keys(tools.services).sort(), ['backend', 'frontend', 'mcp'])
  assert.deepEqual(assistant.services.backend, { command: ['--assistant'] })
  assert.deepEqual(tools.services.backend.command, ['--classroom-tools'])
  assert.equal(tools.services.frontend.build.args.CAMPUS_LEARNING_UI, '1')
  assert.deepEqual(audited, { services: { backend: { command: ['--audited-classroom'] } } })
  const mcp = tools.services.mcp
  assert.deepEqual(batch.mcp, {
    build: { context: './backend', dockerfile: 'Dockerfile.mcp' },
    network: 'classroom_tools', host: 'backend', required_for_host_readiness: false,
  })
  assert.deepEqual(mcp.build, batch.mcp.build)
  assert.deepEqual(mcp.networks, { classroom_tools: { ipv4_address: '${MCP_SERVICE_IP:?Provide MCP_SERVICE_IP}' } })
  assert.deepEqual(tools.networks, {
    classroom_tools: { internal: true, ipam: { config: [{ subnet: '${MCP_NETWORK_SUBNET:?Provide MCP_NETWORK_SUBNET}' }] } },
  })
  assert.deepEqual(tools.services.backend.networks, [batch.mcp.network])
  assert.equal(tools.services.backend.depends_on, undefined)
  for (const key of ['ports', 'expose', 'volumes', 'network_mode', 'privileged']) {
    assert.equal(mcp[key], undefined, 'Classroom tool cannot use ' + key)
  }
  const mcpEnvFile = ['${MCP_PRIVATE_DIR:?Provide MCP_PRIVATE_DIR}/mcp.env']
  assert.deepEqual(mcp.env_file, mcpEnvFile)
  assert.deepEqual(tools.services.backend.env_file, mcpEnvFile)
  assert.equal(mcp.read_only, true)
  assert.deepEqual(mcp.cap_drop, ['ALL'])
  assert.deepEqual(mcp.security_opt, ['no-new-privileges:true'])
  const gateway = assistant.services['model-gateway']
  assert.deepEqual(gateway.build, { context: '${ASSISTANT_GATEWAY_CONTEXT:?Prepare the assistant gateway context}' })
  assert.equal(gateway.environment, undefined)
  assert.deepEqual(gateway.env_file, ['${ASSISTANT_PRIVATE_DIR:?Provide the assistant private runtime directory}/generation.env'])
  assert.deepEqual(gateway.volumes, [{
    type: 'bind', source: '${ASSISTANT_PRIVATE_DIR:?Provide the assistant private runtime directory}/profile.json',
    target: '/run/generation/profile.json', read_only: true, bind: { create_host_path: false },
  }])
  const dockerfile = read('backend/Dockerfile.mcp')
  const toolchain = JSON.parse(read('scripts/toolchain.json'))
  assert.ok(dockerfile.startsWith('FROM ' + toolchain.goImage + ' AS build\n'))
  assert.match(dockerfile, /^HEALTHCHECK .*--timeout=3s .*CMD \["\/mcp","--healthcheck"\]$/m)
  return { services, changes: batch.changes.length,
    registry_sha256: createHash('sha256').update(source).digest('hex') }
}
