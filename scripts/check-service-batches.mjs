import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadBatchInputs, sha256, validateBatch, validateLocalBatchGate } from './service-batches.mjs'
import { validateClassroomServiceBatch } from './classroom-service-batch.mjs'

const inputs = loadBatchInputs()
const batch = validateBatch(inputs)
console.log(`DO-SC-11/13: ${batch.batch}, ${batch.sources.length} registered services; pinned image sources and <=3s probes.`)
const classroom = validateClassroomServiceBatch()
console.log(`DO-SC-11/13: classroom candidate registers ${classroom.services.length} services and ${classroom.changes} local change contracts.`)

// This receipt describes the dated local run. The current inventory check above
// and the runtime verifier still assess the current working tree independently.
const gate = JSON.parse(readFileSync('reports/changes/04E/semantic-refusal-development/gate-success-manifest.json'))
const raw = readFileSync('reports/changes/10/B/local-semantic-batch-2026-11-22.json')
const [reference] = gate.local_raw_evidence.filter(item => item.path === 'output/service-batches/results.json')
assert.equal(sha256(raw), reference.sha256, 'The retained batch result must match its full gate')
const recorded = JSON.parse(raw)
assert.equal(gate.exit_code, 0)
assert.equal(recorded.exit_code, 0)
assert.deepEqual(recorded.source, gate.source_before)
const formal = JSON.parse(readFileSync('reports/changes/04E/semantic-formal-evaluation/query-v15-failed-manifest.json'))
const hybrid = formal.performance.hybrid
const localReceipt = JSON.parse(readFileSync('reports/changes/10/C/local-public-audit-gate/gate15-success.json'))
const accepted = validateLocalBatchGate(localReceipt)
console.log(`本机批次留存验收 ${accepted.finishedAt}：${accepted.imageCount} 个镜像，版本 8 独立 HTTPS 恢复 ${(accepted.rollbackMs / 1000).toFixed(2)} 秒。详见 reports/changes/10/B/README.md。`)
console.log(`04E v15 留存混合检索：${hybrid.successful_http}/${hybrid.samples} 次成功，p95 ${hybrid.p95_ms} ms，质量验收${formal.quality_gate.passed ? '通过' : '未通过'}。`)
console.log('其他待接能力：' + inputs.registry.pending.filter(p => p.change !== '04E').map(p => p.capability).join('、'))
