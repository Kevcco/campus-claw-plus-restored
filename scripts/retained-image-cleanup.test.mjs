import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { checkedProcess } from './independent-checks.mjs'
import { cleanupImageTags } from './retained-image-cleanup.mjs'

const tags = ['campus-mysql-audit-0123456789ab:verification',
  'campus-app-audit-0123456789ab-backend:verification', 'campus-app-audit-0123456789ab-admin:verification']

test('DI-SC-14/25 exact seven accepted current tags include gateway while original six remain accepted', async () => {
  const seven = [tags[0], ...['admin','backend','frontend','document-parser','document-ocr','model-gateway'].map(s => 'campus-app-audit-0123456789ab-' + s + ':verification')]
  for (const count of [6, 7]) {
    const result = await cleanupImageTags(seven.slice(0, count), { execute: async () => ({ status: 0 }) })
    assert.equal(result.length, count); assert.ok(result.every(row => row.ok))
  }
  let executed = false
  await assert.rejects(cleanupImageTags([...seven, 'campus-mysql-audit-abcdef012345:verification'], { execute: async () => { executed = true } }))
  assert.equal(executed, false)
})
function removeFixture(directory) {
  const target = realpathSync(directory)
  assert.equal(dirname(target), realpathSync(tmpdir()))
  assert.match(basename(target), /^campus-cleanup-[A-Za-z0-9]+$/)
  rmSync(target, { recursive: true, force: true })
}
const node = (code, args = [], timeout = 5000) => checkedProcess(process.execPath,
  ['--input-type=module', '-e', code, ...args], timeout)

test('DO-SC-11/13 two real cleanup children must overlap; maximum two and all terminate', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'campus-cleanup-'))
  let active = 0, peak = 0
  const pids = []
  try {
    const child = "import{writeFileSync,existsSync}from'node:fs';const[dir,id]=process.argv.slice(1);console.log(process.pid);writeFileSync(dir+'/'+id,'started');if(Number(id)<2){const other=dir+'/'+(1-Number(id));const timer=setInterval(()=>{if(existsSync(other)){clearInterval(timer);process.exit(0)}},5);setTimeout(()=>process.exit(13),2000).unref()}"
    const results = await cleanupImageTags(tags, { execute: async (command, args, timeout) => {
      assert.equal(command, 'docker'); assert.deepEqual(args.slice(0, 2), ['image', 'rm']); assert.equal(timeout, 30000)
      active++; peak = Math.max(peak, active)
      try {
        const result = await node(child, [directory, String(tags.indexOf(args[2]))])
        pids.push(Number(result.stdout.trim())); return result
      } finally { active-- }
    } })
    assert.equal(peak, 2); assert.equal(active, 0)
    assert.deepEqual(results.map(row => [row.tag, row.ok]), tags.map(tag => [tag, true]))
    for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  } finally { removeFixture(directory) }
})

test('DO-SC-13 failed removal still awaits real sibling cleanup and attempts remaining tags', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'campus-cleanup-')), marker = join(directory, 'cleaned')
  try {
    const results = await cleanupImageTags(tags, { execute: async (_command, args) => {
      const index = tags.indexOf(args[2])
      return index === 0 ? node('process.exit(9)') : index === 1
        ? node("import{writeFileSync}from'node:fs';setTimeout(()=>writeFileSync(process.argv[1],'cleaned'),150)", [marker]) : node('')
    } })
    assert.deepEqual(results.map(row => row.exit_code), [9, 0, 0])
    assert.deepEqual(results.map(row => row.ok), [false, true, true])
    assert.equal(existsSync(marker), true)
  } finally { removeFixture(directory) }
})

test('DO-SC-13 actual timeout and missing executable cannot count as successful cleanup', async () => {
  const results = await cleanupImageTags(tags, { execute: async (_command, args) => tags.indexOf(args[2]) === 0
    ? node('setInterval(()=>{},1000)', [], 100)
    : checkedProcess(join(tmpdir(), 'campus-nonexistent-cleanup-executable-' + process.pid), [], 1000) })
  assert.ok(results.every(row => row.exit_code === null && row.ok === false))
})

test('DO-SC-13 only exact absent-image outcome is idempotent; unsafe inputs execute nothing', async () => {
  const cases = [{ status: 1, stderr: 'Error response from daemon: No such image: test' },
    { status: 9, stderr: 'No such image: test' }, { status: 1, stderr: 'permission denied' }]
  const results = await cleanupImageTags(tags, { execute: async (_command, args) => cases[tags.indexOf(args[2])] })
  assert.deepEqual(results.map(row => row.ok), [true, false, false])
  let calls = 0
  for (const invalid of [['other-project:latest'], ['sha256:' + 'a'.repeat(64)], [tags[0], tags[0]], [...tags, ...tags], null]) {
    await assert.rejects(cleanupImageTags(invalid, { execute: async () => { calls++; return { status: 0 } } }))
  }
  assert.deepEqual(await cleanupImageTags([], { execute: async () => { calls++ } }), [])
  assert.equal(calls, 0)
  const rejected = await cleanupImageTags(tags, { execute: async () => { throw new Error('spawn failed') } })
  assert.ok(rejected.every(row => !row.ok))
})
