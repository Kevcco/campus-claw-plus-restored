import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

export function checkPublicAudit(page) {
  const contract = parse(readFileSync('docs/contracts/openapi.yaml', 'utf8'))
  const expected = ['GET audits']
  for (const [path, operations] of Object.entries(contract.paths)) {
    if (!path.startsWith('/api/v1/')) continue
    for (const [method, operation] of Object.entries(operations)) {
      if (operation['x-contract-status'] === 'current')
        expected.push(method.toUpperCase()+' '+path.slice('/api/v1/'.length).replace(/\{[^}]+\}/g,'#'))
    }
  }
  const source = readFileSync('backend/internal/publicaudit/http.go','utf8')
  const [base, classroom] = source.split('var classroomGradeActions = ')
  const routes = section => Array.from(section.matchAll(/"((?:GET|POST|PUT) [a-z0-9/#-]+)"\s*:\s*"[a-z_]+\.[a-z_]+"/g), m => m[1]).sort()
  const actions = routes(base)
  assert.deepEqual(actions.sort(), expected.sort())
  assert.deepEqual(routes(classroom),[
    'POST assignments/#/rubric',
    'GET submissions/#/grade','PUT submissions/#/grade','POST submissions/#/grade/publish',
    'GET submissions/#/grade/publications/#/mistakes/#/correction','PUT submissions/#/grade/publications/#/mistakes/#/correction',
  ].sort())
  const schemas = 'docs/contracts/schemas'
  const validator = new Ajv2020({strict:true})
  addFormats(validator)
  for (const name of readdirSync(schemas).filter(f => f.endsWith('.schema.json')))
    validator.addSchema(JSON.parse(readFileSync(schemas+'/'+name)))
  const validate = validator.getSchema('https://campusclaw.invalid/contracts/v1/Page.schema.json')
  assert.ok(validate(page),JSON.stringify(validate.errors))
  assert.ok(page.items.length > 0)
  return {registered_operations:actions.length, validated_rows:page.items.length}
}
