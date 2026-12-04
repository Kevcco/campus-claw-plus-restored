import { runStage } from './gate-runner.mjs'
import { validateComponentPhaseMessage } from './document-component-phase.mjs'

// DO-SC-11/13, DI-SC-14: two fixed slots, audited images before runtime.
// HTTPS gets the first freed slot; SQL gets the next. The independent offline
// check remains mandatory, and every started process must terminate first.
export async function runRuntimeBatch(steps, options = {}) {
  if (!Array.isArray(steps) || steps.length !== 3) throw new Error('Exactly one image prerequisite and two isolated runtime suites required')
  const { offlineCandidate, retained8, ...runnerOptions } = options
  const waitForComponent = offlineCandidate?.waitForComponent === true
  const valid = step => step && typeof step.name === 'string' && step.name && typeof step.command === 'string' && step.command &&
    Array.isArray(step.args) && Number.isFinite(step.timeoutMs) && step.timeoutMs > 0
  if (steps.some(step => !valid(step))) throw new Error('Invalid runtime stage')
  if (offlineCandidate && !valid(offlineCandidate)) throw new Error('Invalid offline candidate stage')
  if (offlineCandidate?.waitForComponent !== undefined && typeof offlineCandidate.waitForComponent !== 'boolean') throw new Error('Invalid component phase selection')
  if (retained8 && (!valid(retained8.audit) || !valid(retained8.restore))) throw new Error('Invalid retained 8 stages')
  if (retained8?.overlapRestoreAfterHTTPS !== undefined && typeof retained8.overlapRestoreAfterHTTPS !== 'boolean') throw new Error('Invalid retained 8 overlap selection')
  const planned = [...steps, offlineCandidate, retained8?.audit, retained8?.restore]
  const names = planned.filter(Boolean).map(step => step.name)
  if (new Set(names).size !== names.length) throw new Error('Unique stage names required')
  let componentPhase, resolvePhase
  const phaseReady = waitForComponent ? new Promise(resolve => { resolvePhase = resolve }) : undefined
  const safeStage = async (step, index) => {
    const startedAt = new Date().toISOString()
    let result
    try { result = await runStage(step, { ...runnerOptions, onMessage: (name, message, pid) => {
      if (index !== 3 || !waitForComponent || componentPhase) throw new Error('Unexpected component phase notification')
      validateComponentPhaseMessage(message)
      componentPhase = { message, sender_pid: pid, received_at: new Date().toISOString() }
      resolvePhase({ phaseEvent: true })
    } }) }
    catch { result = { name: step.name, exitCode: 1, reason: 'runner_error', signal: null } }
    if (index === 3 && waitForComponent && result.exitCode === 0 && !componentPhase) result = { ...result, exitCode: 1, reason: 'phase_notification_missing' }
    return { ...result, startedAt, finishedAt: new Date().toISOString(),
      ...(index === 3 && componentPhase ? { componentPhase } : {}) }
  }
  const running = new Map(), finished = new Map()
  const start = (index, step) => running.set(index, safeStage(step, index).then(result => ({ index, result })))
  start(0, steps[0])
  if (offlineCandidate) start(3, waitForComponent ? { ...offlineCandidate, ipc: true } : offlineCandidate)
  const launched = index => running.has(index) || finished.has(index)
  const passed = index => finished.get(index)?.exitCode === 0
  const candidates = retained8 ? [1, 4, 2, 5] : [1, 2]
  const canStart = index => {
    if (index === 4) return true
    if (index === 1) return !waitForComponent || componentPhase || finished.has(3)
    if (index === 2) return launched(1) && (!retained8 || passed(4))
    // Default preserves the historical serialized schedule. The current batch
    // may use the slot released by HTTPS: SQL and rollback have distinct owned
    // networks/volumes, and the two-slot limit below still applies.
    return passed(1) && passed(4) && (retained8.overlapRestoreAfterHTTPS ? launched(2) : finished.has(2))
  }
  while (running.size) {
    const event = await Promise.race([...running.values(), ...(waitForComponent && !componentPhase && !finished.has(3) ? [phaseReady] : [])])
    if (!event.phaseEvent) { running.delete(event.index); finished.set(event.index, event.result) }
    if (passed(0) && !runnerOptions.signal?.aborted) {
      for (const index of candidates) {
        if (running.size === 2) break
        if (!launched(index) && canStart(index)) start(index, planned[index])
      }
    }
  }
  const results = [...finished.keys()].sort((a,b) => a-b).map(index => finished.get(index))
  const notRun = planned.flatMap((step, index) => step && !finished.has(index) ? [step.name] : [])
  return { exitCode: results.find(result => result.exitCode !== 0)?.exitCode ?? (runnerOptions.signal?.aborted ? 130 : notRun.length ? 1 : 0),
    results, notRun }
}
