import assert from 'node:assert/strict'
import test from 'node:test'
import { assignmentLabelsClient, validLearningLabel } from '../src/learning/assignment-labels.ts'

test('Teacher reads and updates assignment and rubric labels with the previous value', async () => {
  const signal = new AbortController().signal
  const calls = []
  const client = assignmentLabelsClient(async (path, options) => {
    calls.push([path, options.body])
    if (path.endsWith('/rubrics/2/3')) return { topic: options.body.topic }
    if (path.endsWith('/rubrics/2')) return { items: [{ criterion_id: '3', description: '等式的性质', topic: '' }] }
    return { subject: options.body?.subject ?? '数学' }
  })
  assert.equal(await client.subject('1', signal), '数学')
  await client.setSubject('1', '数学', '', signal)
  const rubric = await client.rubric('1', 2, signal)
  assert.deepEqual(rubric[0], { criterion_id: '3', description: '等式的性质', topic: '' })
  await client.setTopic('1', 2, '3', '', '方程', signal)
  const path = '/api/v1/learning-workspace/assignment-labels/1'
  assert.deepEqual(calls, [[path, undefined], [path, { previous: '数学', subject: '' }],
    [path + '/rubrics/2', undefined], [path + '/rubrics/2/3', { previous: '', topic: '方程' }]])
})

test('Labels use Unicode scalar limits and reject reserved or malformed metadata', async () => {
  const signal = new AbortController().signal
  assert.equal(validLearningLabel('𠮷'.repeat(40), 40), true)
  for (const bad of ['待归类', ' 数学', '行\n尾', '𠮷'.repeat(41), '\uD800']) assert.equal(validLearningLabel(bad, 40), false)
  let calls = 0
  const client = assignmentLabelsClient(async () => { ++calls; return { items: [{ criterion_id: '0', description: '评分项', topic: '' }] } })
  await assert.rejects(client.setSubject('1', '', '待归类', signal))
  await assert.rejects(client.setTopic('1', 0, '3', '', '方程', signal))
  assert.equal(calls, 0)
  await assert.rejects(client.rubric('1', 2, signal))
})
