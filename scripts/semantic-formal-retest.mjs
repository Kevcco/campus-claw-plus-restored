import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { formalSHA, validateFormalPlan } from './semantic-formal-preparation.mjs'

export const retestAuthorization = 'user-authorized-formal-retest-with-hybrid-p95-8000ms'
export const retestPerformancePath = 'docs/contracts/semantic-v1/formal-performance-v1.json'
const roles = ['admin', 'backend', 'document-ocr', 'document-parser', 'frontend', 'model-gateway', 'mysql']
const json = path => JSON.parse(readFileSync(path))

export function loadRetestPlan(frozen) {
  const policy = json(retestPerformancePath)
  assert.equal(policy.authorization, retestAuthorization)
  assert.equal(policy.primary_mode, 'hybrid')
  assert.equal(policy.p95_upper_ms, 8000)
  assert.equal(policy.samples, 100)
  assert.equal(policy.fixed_warmups_per_mode, 3)
  assert.equal(policy.all_samples_required, true)
  assert.equal(policy.automatic_retry, false)
  assert.equal(policy.source_jobs, 0)
  assert.equal(policy.source_artifacts_reused, 1000)
  assert.equal(policy.maximum_provider_calls, 206)
  assert.equal(policy.budget_limit_micro_cny, 20000000)
  assert.equal(frozen.paid_query_authorization, retestAuthorization)
  assert.equal(frozen.automatic_rebuild_or_query_retry, false)
  assert.equal(frozen.execution_stage, 'query-only')
  assert.equal(frozen.remaining_document_inputs, 0)
  assert.ok(frozen.references.some(ref => ref.path === retestPerformancePath))
  assert.ok(frozen.references.some(ref => ref.path === policy.previous_result))
  const baseline = readFileSync(policy.baseline_runtime)
  assert.equal(formalSHA(baseline), '1990157655ec129fce308a2154242c569fc7ed3e9d45c4071f7701335ac503c3')
  const plan = JSON.parse(baseline)
  const updates = new Map(frozen.source_updates.map(ref => [ref.path, ref]))
  assert.equal(updates.size, frozen.source_updates.length)
  for (const group of ['app_sources', 'execution_sources']) {
    plan[group] = plan[group].map(ref => {
      const update = updates.get(ref.path)
      if (!update) return ref
      updates.delete(ref.path)
      assert.equal(update.previous_sha256, ref.sha256)
      assert.notEqual(update.previous_sha256, update.sha256)
      return { path: ref.path, sha256: update.sha256 }
    })
  }
  assert.equal(updates.size, 0)
  validateFormalPlan(plan)
  assert.equal(plan.budgets_ms.query_model, policy.query_model_ms)
  assert.equal(plan.budgets_ms.public_query, policy.public_search_ms)
  plan.evaluation.p95_upper_ms = policy.p95_upper_ms
  return plan
}

export function loadRetestImages(frozen) {
  const directory = resolve(frozen.retention_directory)
  const audits = ['mysql', 'application'].map(name => {
    const path = resolve(directory, name+'-audit.json')
    assert.ok(frozen.references.some(ref => resolve(ref.path) === path))
    const audit = json(path)
    assert.equal(audit.exit_code, 0)
    return audit
  })
  const entries = [{ ...audits[0].summary, service: 'mysql' },
    ...audits[1].summaries.filter(report => report.service)]
  assert.deepEqual(entries.map(row => row.service).sort(), roles)
  assert.deepEqual(Object.keys(frozen.images).sort(), roles)
  const services = {}, files = []
  for (const row of entries) {
    const role = row.service, { image_id: id, layers } = frozen.images[role]
    assert.match(id, /^sha256:[a-f0-9]{64}$/)
    assert.equal(row.image_id, id)
    assert.equal(row.HIGH, 0)
    assert.equal(row.CRITICAL, 0)
    const scan = readFileSync(resolve(directory, role+'-scan.json'))
    assert.equal(formalSHA(scan), row.raw_sha256)
    const results = JSON.parse(scan).Results
    assert.ok(results.length && results.every(item => !item.Vulnerabilities?.length))
    assert.ok(layers.length && layers.every(layer => /^sha256:[a-f0-9]{64}$/.test(layer)))
    services[role] = { image: id, pull_policy: 'never' }
    files.push({ role, image_id: id, layers })
  }
  return { files, services }
}
