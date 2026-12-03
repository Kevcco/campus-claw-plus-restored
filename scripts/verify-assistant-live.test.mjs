import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { validateTeachingUsage } from './verify-assistant-live.mjs'

const runner = fileURLToPath(new URL('./verify-assistant-local.mjs', import.meta.url))

for (const [flag, stem] of [
  ['--deepseek-live', 'deepseek-live-v1'],
  ['--teaching-skills-live', 'teaching-skills-live-v1'],
]) {
  for (const suffix of ['claim', 'results']) {
    test(`${flag} rejects an existing ${suffix} before local setup`, () => {
      const workspace = mkdtempSync(join(tmpdir(), 'campus-assistant-preflight-'))
      const output = join(workspace, 'output')
      const history = join(output, 'assistant-test')
      const filename = `${stem}.${suffix}.json`
      const marker = join(history, filename)
      mkdirSync(history, { recursive: true })
      writeFileSync(marker, '{}\n', { flag: 'wx' })
      try {
        const run = spawnSync(process.execPath, [runner, flag], {
          cwd: workspace, encoding: 'utf8', timeout: 5000, windowsHide: true,
        })
        assert.equal(run.error, undefined)
        assert.equal(run.status, 1)
        assert.match(run.stderr, /Live authorization was already claimed/)
        assert.deepEqual(readdirSync(workspace), ['output'])
        assert.deepEqual(readdirSync(history), [filename])
        assert.equal(readFileSync(marker, 'utf8'), '{}\n')
      } finally {
        unlinkSync(marker)
        rmdirSync(history)
        rmdirSync(output)
        rmdirSync(workspace)
      }
    })
  }
}

test('07B reconciles gateway usage even when the application rejected the output', () => {
  const pricing = JSON.parse(readFileSync(new URL('../docs/contracts/assistant-v1/deepseek-flash.profile.json', import.meta.url), 'utf8'))
  const gatewayUsage = {input_tokens: 100, output_tokens: 25, cache_hit_tokens: 40, actual: 483}
  const result = {
    case_receipts: [
      {case: 'guide-01', state: 'settled', actual: 483},
      {case: 'guide-02', state: 'unknown', actual: null},
      {case: 'grade-05', state: 'absent', actual: null},
    ],
    outcomes: [
      {output: {Usage: null, Reply: {usage: null}}},
      {output: {Usage: null, Reply: {usage: null}}},
      {output: {Usage: null, Reply: {usage: null}}},
    ],
    upstream: [{case: 'guide-01', usage: gatewayUsage}, {case: 'guide-02', usage: null}],
  }
  validateTeachingUsage(result, pricing)

  const missing = structuredClone(result)
  missing.upstream[0].usage = null
  assert.throws(() => validateTeachingUsage(missing, pricing), /Known usage missing/)

  const changedCharge = structuredClone(result)
  changedCharge.case_receipts[0].actual = 482
  assert.throws(() => validateTeachingUsage(changedCharge, pricing), /Ledger charge differs/)

  const wrongPrice = structuredClone(result)
  wrongPrice.upstream[0].usage.cache_hit_tokens = 0
  assert.throws(() => validateTeachingUsage(wrongPrice, pricing), /price do not reconcile/)

  const wrongUsage = structuredClone(result)
  wrongUsage.outcomes[0].output.Reply.usage = {input_tokens: 100, output_tokens: 26}
  assert.throws(() => validateTeachingUsage(wrongUsage, pricing), { name: 'AssertionError' })
  wrongUsage.outcomes[0].output.Reply.usage.output_tokens = 25
  validateTeachingUsage(wrongUsage, pricing)
})
