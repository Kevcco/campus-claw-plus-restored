import assert from 'node:assert/strict'
import { checkedProcess } from './independent-checks.mjs'

// DO-SC-11/13: current-run tag selection remains in retainedImageTags.
// This final phase always attempts every selected tag and awaits both workers.
export async function cleanupImageTags(tags, { execute = checkedProcess } = {}) {
  assert.ok(Array.isArray(tags) && tags.length <= 7)
  assert.equal(new Set(tags).size, tags.length)
  for (const tag of tags) assert.match(tag, /^campus-(?:mysql-audit-[a-f0-9]{12}|app-audit-[a-f0-9]{12}-(?:backend|admin|frontend|document-parser|document-ocr|model-gateway)):verification$/)
  const results = new Array(tags.length)
  let cursor = 0
  async function worker() {
    while (cursor < tags.length) {
      const index = cursor++, tag = tags[index]
      try {
        const result = await execute('docker', ['image', 'rm', tag], 30000)
        results[index] = { tag, exit_code: result.status,
          ok: result.status === 0 || (result.status === 1 && /\bNo such image: /.test(result.stderr ?? '')),
          duration_ms: result.duration_ms }
      } catch {
        results[index] = { tag, exit_code: null, ok: false, error: 'Image cleanup process failed' }
      }
    }
  }
  await Promise.all([worker(), worker()])
  return results
}
