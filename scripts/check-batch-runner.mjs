import { runStage } from './gate-runner.mjs'

// DO-SC-04/14: each suite owns its database and evidence directory. Keep at
// most two alive, stop dequeuing after failure, and await all started cleanup.
export async function runCheckBatch(steps, options = {}) {
  if (!Array.isArray(steps) || steps.length === 0 || steps.some(s =>
    !s?.name || !s.command || !Array.isArray(s.args) || !Number.isFinite(s.timeoutMs) || s.timeoutMs <= 0)
    || new Set(steps.map(s => s.name)).size !== steps.length) throw new Error('Nonempty unique bounded check stages required')
  const results = new Map()
  let cursor = 0, failed = false
  async function worker() {
    while (!failed && !options.signal?.aborted && cursor < steps.length) {
      const index = cursor++, step = steps[index]
      let result
      try { result = await runStage(step, options) }
      catch { result = { name: step.name, exitCode: 1, reason: 'runner_error', signal: null } }
      results.set(index, result)
      if (result.exitCode !== 0) failed = true
    }
  }
  const settled = await Promise.allSettled([worker(), worker()])
  const runnerError = settled.some(r => r.status === 'rejected')
  const ordered = [...results].sort(([a], [b]) => a - b).map(([, result]) => result)
  return { exitCode: ordered.find(r => r.exitCode !== 0)?.exitCode ?? (options.signal?.aborted ? 130 : runnerError || results.size !== steps.length ? 1 : 0),
    results: ordered, notRun: steps.filter((_, i) => !results.has(i)).map(s => s.name) }
}
