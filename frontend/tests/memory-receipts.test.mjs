import test from 'node:test'
import assert from 'node:assert/strict'
import { notesForTurn, readMemoryReceipts } from '../src/learning/memory-receipts.ts'

test('AE-03 receipts require exact conversation and turn source, never model claims', () => {
  const note = (source, topic = '判别式') => ({ source, topic, evidence: '我不会判别式' })
  const actual = note('对话 · 1 / 消息 2')
  const notes = [actual, note('对话 · 10 / 消息 2'), note('对话 · 1 / 消息 20'), note('已发布反馈 · 1'), note('模型说：已保存')]
  assert.deepEqual(notesForTurn(notes, '1', '2'), [actual])
  assert.deepEqual(notesForTurn([], '1', '2'), []) // forgotten source has no receipt
})

test('AE-03 completed read returns server records, failed read cannot claim success', async () => {
  const updates = [], signal = new AbortController().signal
  await readMemoryReceipts(async () => [{ source: '对话 · 1 / 消息 2', topic: '判别式', evidence: '我不会' }], signal, (...v) => updates.push(v))
  assert.equal(updates[0][0][0].topic, '判别式'); assert.equal(updates[0][1], false)
  await readMemoryReceipts(async () => { throw new Error('offline') }, signal, (...v) => updates.push(v))
  assert.deepEqual(updates[1], [[], true])
})

for (const failure of [false, true]) test(`AE-03 superseded read cannot update another conversation or identity (${failure})`, async () => {
  const controller = new AbortController(), updates = []
  let finish
  const read = new Promise((resolve, reject) => { finish = () => failure ? reject(new Error('late')) : resolve([]) })
  const pending = readMemoryReceipts(() => read, controller.signal, (...v) => updates.push(v))
  controller.abort(); finish(); await pending
  assert.deepEqual(updates, [])
})
