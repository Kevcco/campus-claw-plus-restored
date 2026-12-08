import assert from 'node:assert/strict'
import test from 'node:test'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

const file = 'docs/contracts/knowledge-point-practice/openapi.json'
const base = '/api/v1/learning-workspace/practice'
const load = () => SwaggerParser.dereference(file)
const compile = schema => addFormats(new Ajv2020({strict:false})).compile(schema)

test('practice routes declare authorized roles and bounded, session-scoped inputs', async () => {
  const api = await load()
  const path = tail => api.paths[base + tail]
  assert.deepEqual(api.security, [{sessionBearer:[]}])
  assert.deepEqual(Object.keys(path('/candidates')), ['get'])
  assert.deepEqual(path('/candidates').get.parameters.map(p => p.name).sort(), ['as_of','days','page','subject','topic'])
  assert.deepEqual(path('/assignments/{assignment_id}').get['x-roles'], ['teacher','student'])
  assert.deepEqual(path('/from/{submission_id}/{publication_version}/{criterion_id}').get['x-roles'], ['student'])
  for (const suffix of ['/publish','/generate']) {
    const action = path('/drafts/{draft_id}'+suffix).post
    assert.deepEqual(action['x-roles'], ['teacher'])
    assert.ok(action.responses['409'])
    const check = compile(action.requestBody.content['application/json'].schema)
    const valid = {expected_version:2,request_id:'b'.repeat(32)}
    assert.ok(check(valid))
    for (const invalid of [{expected_version:0},{request_id:'B'.repeat(32)},{class_id:'7'},{teacher_id:'1'}]) {
      assert.equal(check({...valid,...invalid}), false)
    }
  }
  const conflict = path('/drafts/{draft_id}/publish').post.responses[409].content['application/json']
  assert.ok(compile(conflict.schema)(conflict.examples.changed.value))
  assert.equal(conflict.examples.changed.value.error.code,'PRACTICE_SELECTION_CHANGED')
})

test('practice drafts carry exact feedback and material versions without accepting scope overrides', async () => {
  const api = await load()
  const schema = api.components.schemas
  const draft = compile(schema.EditDraft)
  const source = {submission_id:'10',publication_version:2,criterion_id:'1',rubric_version:1,title:'分数运算',description:'通分'}
  const selected = {student_id:'9',sources:[source]}
  const valid = {subject:'数学',topic:'通分',days:'7',as_of:'2026-12-06T07:30:00Z',expected_version:1,
    students:[selected],questions:[{text:'给出步骤\n解释理由',criterion:'过程完整',max_score:10}],material_id:'7',material_version:2}
  assert.ok(draft(valid))
  for (const override of [{subject:'待归类'},{days:'all'},{material_version:0},{material_id:''},
    {class_id:'2'},{students:[{...selected,sources:[]}]},{students:[{...selected,sources:[{...source,publication_version:1}]}]}]) {
    assert.equal(draft({...valid,...override}), false)
  }
  const generated = compile(schema.Suggestion)
  const suggestion = {material_id:'7',material_version:2,excerpt:'同分母分数可直接相加。',offset:0,questions:valid.questions}
  assert.ok(generated(suggestion))
  for (const override of [{excerpt:''},{questions:[]},{questions:[{text:' ',criterion:'通分',max_score:10}]},{students:[selected]}]) {
    assert.equal(generated({...suggestion,...override}), false)
  }
})

test('practice progress links are versioned and distinguish submissions from published feedback', async () => {
  const api = await load()
  const check = compile(api.components.schemas.Progress)
  const row = {student_id:'9',name:'练习账号',state:'submitted',submissions:[{submission_id:'14',published:false}],
    sources:[{submission_id:'10',publication_version:2,criterion_id:'1',available:false}]}
  assert.ok(check({assignment_id:'11',students:[row]}))
  for (const patch of [{state:'mastered'},{reference_answer:'答案'},{submissions:[{submission_id:'14'}]}]) {
    assert.equal(check({assignment_id:'11',students:[{...row,...patch}]}), false)
  }
})
