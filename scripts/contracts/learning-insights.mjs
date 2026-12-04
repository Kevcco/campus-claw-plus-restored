import assert from 'node:assert/strict'
import test from 'node:test'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

test('learning insights contract distinguishes field scope, missing dates, and empty labels', async () => {
  const api = await SwaggerParser.dereference('docs/contracts/classroom-learning-insights/openapi.json')
  const page = api.paths['/api/v1/learning-workspace/insights']
  assert.deepEqual(page.parameters.map(p => p.name).sort(), ['days','detail','page','state','subject','topic'])
  const compile = schema => addFormats(new Ajv2020({ strict: false })).compile(
    JSON.parse(JSON.stringify(schema, (key, value) => key === '$id' || key === '$schema' ? undefined : value)))
  const result = compile(page.get.responses[200].content['application/json'].schema)
  const item = { submission_id:'5', assignment_id:'2', title:'分数', publication_version:2, criterion_id:'1',
    description:'通分', score:5, max_score:10, subject:'', topic:'', published_at:null, corrected:true,
    corrected_at:null, recheck_result:'', rechecked_at:null }
  const fixture = { days:'all', as_of:'2026-12-04T12:30:00Z', page:1, total:1, items:[item], subjects:[], topics:[],
    totals:{mistakes:1,corrected:1,passed:0,needs_practice:0,uncertain:0,unreviewed:1} }
  assert.equal(result(fixture), true, JSON.stringify(result.errors))
  for (const badItem of [{private_notes:'私人'}, {submission_id:'0'}, {recheck_result:'mastered'}, {corrected_at:'未知'}]) {
    assert.equal(result({...fixture, items:[{...item,...badItem}]}), false)
  }
  const labels = api.paths['/api/v1/learning-workspace/assignment-labels/{assignment_id}']
  const subject = compile(labels.put.requestBody.content['application/json'].schema)
  assert.ok(subject({previous:'数学',subject:''}))
  for (const body of [{subject:'语文'},{previous:'',subject:' 数学'},{previous:'',subject:'待归类'},{previous:'',subject:'数学',class_id:'3'}]) {
    assert.equal(subject(body), false)
  }
})
