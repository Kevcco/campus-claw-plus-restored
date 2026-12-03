import assert from 'node:assert/strict'

const keys = (value, expected) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...expected].sort().join(',')
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value))

export function validateComponentPhaseMessage(message) {
  assert.ok(keys(message, ['event','run_id','image_id','source_fingerprint']), 'Invalid component phase fields')
  assert.ok(message.event === 'document-component-ready', 'Invalid component phase event')
  assert.ok(typeof message.run_id === 'string' && /^campus-di-[a-f0-9]{12}$/.test(message.run_id), 'Invalid component phase run')
  assert.ok(typeof message.image_id === 'string' && /^sha256:[a-f0-9]{64}$/.test(message.image_id), 'Invalid component phase image')
  assert.ok(typeof message.source_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(message.source_fingerprint), 'Invalid component phase source')
}

// This proof supplements all original component, scan and current-run checks.
export function validateComponentPhaseReceipt(phase, candidate, started, finished) {
  assert.ok(keys(phase, ['message','sender_pid','received_at']), 'Missing component phase receipt')
  validateComponentPhaseMessage(phase.message)
  assert.ok(Number.isInteger(phase.sender_pid) && phase.sender_pid > 0, 'Invalid component phase sender')
  assert.ok(stamp(phase.received_at) && Number.isFinite(started) && Number.isFinite(finished) && finished >= started,
    'Invalid component phase time')
  assert.ok(Date.parse(phase.received_at) >= started && Date.parse(phase.received_at) <= finished, 'Stale component phase receipt')
  const emitted = candidate?.component_ready
  assert.ok(keys(emitted, ['message','sender_pid','emitted_at','notified']), 'Missing component phase producer')
  validateComponentPhaseMessage(emitted.message)
  assert.ok(emitted.notified === true && emitted.sender_pid === phase.sender_pid, 'Component phase sender mismatch')
  assert.ok(stamp(emitted.emitted_at) && Date.parse(emitted.emitted_at) >= started &&
    Date.parse(emitted.emitted_at) <= Date.parse(phase.received_at), 'Component phase emission mismatch')
  for (const name of ['event','run_id','image_id','source_fingerprint']) {
    assert.ok(emitted.message[name] === phase.message[name], 'Component phase message mismatch')
  }
  assert.ok(phase.message.run_id === candidate.run_id && phase.message.image_id === candidate.image_id &&
    phase.message.source_fingerprint === candidate.source?.fingerprint, 'Component phase candidate mismatch')
  return { run_id: candidate.run_id, image_id: candidate.image_id, sender_pid: phase.sender_pid,
    component_ready_at: emitted.emitted_at, received_at: phase.received_at }
}
