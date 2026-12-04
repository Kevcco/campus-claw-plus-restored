import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import SwaggerParser from '@apidevtools/swagger-parser'

const root = resolve('docs/contracts')
const shared = resolve(root, 'schemas')
const prefix = 'https://campusclaw.invalid/contracts/v1/'
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const validator = addFormats(new Ajv2020({ strict: false }))
for (const name of readdirSync(shared).filter(name => name.endsWith('.schema.json'))) {
  validator.addSchema(read(resolve(shared, name)))
}
const source = read(resolve(root, 'grade-review-v1/grade-review.schema.json'))
validator.addSchema(source)
const api = await SwaggerParser.dereference(resolve(root, 'grade-review-v1/openapi.json'), {
  resolve: {
    http: false,
    project: {
      order: 1,
      canRead: ({ url }) => url.startsWith(prefix),
      read: ({ url }) => {
        const file = url.slice(prefix.length)
        assert.match(file, /^[a-zA-Z0-9.-]+\.schema\.json$/)
        return readFileSync(resolve(shared, file), 'utf8')
      },
    },
  },
})
const base = '/api/v1/submissions/{id}/grade'
const grade = api.paths[base]
const publish = api.paths[base + '/publish'].post
const correction = api.paths[base + '/publications/{version}/mistakes/{criterion}/correction']
const request = operation => operation.requestBody.content['application/json'].schema
const response = (operation, code = 200) => operation.responses[code].content['application/json'].schema
const score = { criterion_id: '1', score: 55 }
const item = { ...score, max_score: 100, description: '列算式' }
const draft = { version: 2, items: [item], reason: '需要过程', total_score: 55, max_total: 100 }
const published = { review: draft, original_answer: '7' }
const submitted = { version: 1, status: 'submitted', body: '3+4=7' }
const detail = { publication_version: 2, item, feedback: '需要过程', original_answer: '7', correction: null }
const error = { request_id: 'a'.repeat(32), error: { code: 'CONFLICT', message: '版本冲突', fields: [], details: null } }
const cases = [
  ['reviewInput', request(grade.put), { expected_version: 1, items: [score], reason: '需要过程' },
    { expected_version: 1, items: [{ criterion_id: '1' }], reason: '需要过程' }],
  ['publishInput', request(publish), { expected_version: 2 }, { expected_version: 1 }],
  ['review', response(grade.put), draft, { ...draft, version: 0 }],
  ['publication', response(publish), published, { ...published, original_answer: '' }],
  ['view', response(grade.get), { submission_id: '2', version: 2, draft }, { submission_id: '2', draft }],
  ['view', response(grade.get), { submission_id: '2', published }, { submission_id: '0', published }],
  ['correctionInput', request(correction.put), { expected_version: 0, body: '3+4=7' }, { body: '3+4=7' }],
  ['correction', response(correction.put), submitted, { ...submitted, status: 'mastered' }],
  ['correctionView', response(correction.get), detail, { ...detail, correction: {} }],
  ['Error', response(publish, 409), error, { ...error, error: { ...error.error, code: 'FAKE' } }],
]
for (const [name, schema, valid, invalid] of cases) {
  const independent = validator.compile({ $ref: name === 'Error' ? prefix + 'Error.schema.json' : source.$id + '#/$defs/' + name })
  const stripped = JSON.parse(JSON.stringify(schema, (k, v) => k === '$id' || k === '$schema' ? undefined : v))
  const openAPI = validator.compile(stripped)
  for (const validate of [independent, openAPI]) {
    assert.equal(validate(valid), true, name + ': ' + JSON.stringify(validate.errors))
    assert.equal(validate(invalid), false, name)
  }
}
console.log('08: 10 accepted and 10 rejected cases agree in JSON Schema and OpenAPI')
