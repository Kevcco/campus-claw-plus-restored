import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname, relative, isAbsolute } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import SwaggerParser from '@apidevtools/swagger-parser'
import { parseDocument } from 'yaml'
import { validateOperationBoundary, validateConfigSample, validateOutboundCandidate } from './contracts/validate.mjs'

import { validateIdentityPhase } from './contracts/identity-phase.mjs'
import { assignmentBoundaryFixtures } from './contracts/assignments.mjs'
import { materialBoundaryFixtures } from './contracts/materials.mjs'
import { documentBoundaryFixtures } from './contracts/documents.mjs'
import { validateDocumentIntegration } from './contracts/document-integration.mjs'
import {auxiliarySchemaFiles,ocrBoundaryFixtures} from './contracts/ocr-runtime.mjs'

const root = resolve('docs/contracts')
const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'))
const document = parseDocument(readFileSync(resolve(root, 'openapi.yaml'), 'utf8'), { uniqueKeys: true })
assert.equal(document.errors.length, 0, 'Invalid YAML or duplicate key')
const api = document.toJS()
const auxiliarySources=auxiliarySchemaFiles.map(path=>json(path))
const schemaDocuments=[...readdirSync(resolve(root,'schemas')).filter(n=>n.endsWith('.schema.json')).map(n=>({file:resolve(root,'schemas',n),source:json('schemas/'+n)})),
 ...auxiliarySources.map((source,i)=>({file:resolve(root,auxiliarySchemaFiles[i]),source}))]
const localSchemaIDs=new Set(schemaDocuments.map(s=>s.source.$id))
const schemaByID=new Map(schemaDocuments.map(s=>[s.source.$id,s]))
const schemaByFile=new Map(schemaDocuments.map(s=>[s.file,s]))
function localReference(ref,file){
 const[path,fragment='']=ref.split('#')
 const entry=path?(/^[a-z]+:/i.test(path)?schemaByID.get(path):schemaByFile.get(resolve(dirname(file),path))):schemaByFile.get(file)
 assert.ok(entry,'Only declared local schemas can supply inherited constraints')
 let source=entry.source
 if(fragment){assert.ok(fragment.startsWith('/'));for(const part of fragment.slice(1).split('/'))source=source?.[part.replaceAll('~1','/').replaceAll('~0','~')]}
 assert.ok(source&&typeof source==='object','Unknown local JSON Pointer')
 return{source,file:entry.file}
}
function inheritedClosedObject(schema,file,seen=new Set()){
 if(!schema||typeof schema!=='object'||seen.has(schema))return false
 seen.add(schema)
 if(schema.additionalProperties===false&&schema.properties)return true
 if(schema.$ref){const ref=localReference(schema.$ref,file);if(inheritedClosedObject(ref.source,ref.file,seen))return true}
 if(schema.allOf?.some(s=>inheritedClosedObject(s,file,new Set(seen))))return true
 return false
}
validateOperationBoundary(api, json('endpoint-register.json'))
validateConfigSample(readFileSync('.env.example', 'utf8'), json('config-register.json'))
validateOutboundCandidate(json('config-register.json'))
validateIdentityPhase(api, json('config-register.json'), json('identity-phase.json'))

// Reject remote and escaping references before the parser can read anything.
function inspect(value, file, inSchema = false, inheritedClosed = false) {
  if (!value || typeof value !== 'object') return
  if (value.$ref) {
    const [path] = value.$ref.split('#')
    assert.ok(!isAbsolute(path),'Only local contract refs allowed')
    if (/^[a-z]+:/i.test(path)) {
      assert.ok(localSchemaIDs.has(path),'Unknown canonical contract ref; network resolution forbidden')
    } else if (path) {
      const target = resolve(dirname(file), path)
      const rel = relative(root, target)
      assert.ok(!rel.startsWith('..') && !isAbsolute(rel), 'Reference escapes contracts')
    }
  }
  if (inSchema && value.type === 'object' && !inheritedClosed) {
    assert.equal(value.additionalProperties, false, 'Contract objects must be closed')
    assert.ok(value.properties, 'No arbitrary object placeholders')
    assert.deepEqual([...(value.required ?? [])].sort(), Object.keys(value.properties).sort(), 'Every declared field is required; optionality uses null')
  }
  assert.equal(value.nullable, undefined, 'OpenAPI 3.0 nullable is forbidden')
  // JSON Schema 2020-12 allows sibling refinements beside $ref. An items
  // refinement inherits closure only when the referenced array's real item
  // schema proves it; arbitrary type:object/allOf still fails the original rule.
  const referenced=inSchema&&value.$ref?localReference(value.$ref,file):undefined
  for (const [key,child] of Object.entries(value)) {
    const closed=key==='items'&&referenced?inheritedClosedObject(referenced.source.items,referenced.file):false
    inspect(child,file,inSchema,closed)
  }
}
inspect(api, resolve(root, 'openapi.yaml'))
for(const [i,source]of auxiliarySources.entries())inspect(source,resolve(root,auxiliarySchemaFiles[i]),true)
const sources = readdirSync(resolve(root, 'schemas')).filter(x => x.endsWith('.schema.json')).map(file => {
  const source = json(`schemas/${file}`)
  assert.equal(source.$schema, api.jsonSchemaDialect)
  inspect(source, resolve(root, 'schemas', file), true)
  const name = file.slice(0, -12)
  assert.deepEqual(api.components.schemas[name], { $ref: `./schemas/${file}` }, 'OpenAPI must reference the sole Schema source')
  return source
})
assert.equal(Object.keys(api.components.schemas).length, sources.length)
function validator() {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true })
  addFormats(ajv)
  return ajv
}
const standalone = validator()
const allSources=[...sources,...auxiliarySources]
allSources.forEach(source => standalone.addSchema(source))
sources.forEach(source => assert.ok(standalone.getSchema(source.$id)))

// Structural OpenAPI 3.1 validation plus local-only dereferencing.
const parsed = await SwaggerParser.validate(resolve(root, 'openapi.yaml'), {
  resolve: {
    http: false,
    // $id establishes canonical URLs. Resolve only the already-loaded local
    // sources; never perform network requests for those identifiers.
    contracts: {
      order: 1,
      canRead: file => allSources.some(source => source.$id === file.url),
      read: file => JSON.stringify(allSources.find(source => source.$id === file.url)),
    },
  }, dereference: { circular: false },
})
// After dereferencing, IDs are redundant and can collide when nested repeatedly.
// Remove identifiers only; no validation keyword or constraint is removed.
function withoutIds(value) {
  if (Array.isArray(value)) return value.map(withoutIds)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== '$id').map(([k, v]) => [k, withoutIds(v)]))
}
const dereferenced = validator()
const validators = new Map(Object.entries(parsed.components.schemas).map(([name, schema]) => [name, dereferenced.compile(withoutIds(schema))]))
const fixtures = json('fixtures/schema-cases.json')
const semantic = json('fixtures/semantic-cases.json')
// Semantic tests must start from structurally valid shared contract values.
const semanticFixtures = [
  { name: 'semantic citation', schema: 'Citation', data: semantic.citation, valid: true },
  { name: 'semantic grade', schema: 'GradeResult', data: semantic.grade, valid: true },
  ...Object.entries(semantic.sse).map(([event, data]) => ({
    name: `semantic SSE ${event}`, schema: 'SSE', data: { event, data }, valid: true,
  })),
]
const boundaryFixtures = [...materialBoundaryFixtures(), ...assignmentBoundaryFixtures(), ...documentBoundaryFixtures(),...ocrBoundaryFixtures()]
for (const fixture of [...fixtures, ...semanticFixtures, ...boundaryFixtures]) {
  const a = standalone.getSchema(`https://campusclaw.invalid/contracts/v1/${fixture.schema}.schema.json`)
  const b = validators.get(fixture.schema)
  assert.ok(a && b, `Unknown schema ${fixture.schema}`)
  const sourceResult = a(structuredClone(fixture.data))
  const derefResult = b(structuredClone(fixture.data))
  assert.equal(sourceResult, fixture.valid, `Standalone: ${fixture.name}: ${JSON.stringify(a.errors)}`)
  assert.equal(derefResult, fixture.valid, `OpenAPI: ${fixture.name}: ${JSON.stringify(b.errors)}`)
  assert.equal(sourceResult, derefResult, `Dialect disagreement: ${fixture.name}`)
}
let exampleCount = 0
function checkExamples(value) {
  if (!value || typeof value !== 'object') return
  if (value.schema && value.examples) {
    const check = validator().compile(withoutIds(value.schema))
    for (const example of Object.values(value.examples)) {
      assert.ok(check(example.value), `Invalid operation example: ${JSON.stringify(check.errors)}`)
      exampleCount++
    }
  }
  for (const child of Object.values(value)) checkExamples(child)
}
checkExamples(parsed.paths)
console.log(`Contracts: ${sources.length} schemas; ${fixtures.length} positive/negative fixtures, ${semanticFixtures.length} semantic inputs and ${boundaryFixtures.length} generated boundary cases agree in both paths; ${exampleCount} operation examples;37 current identity/health/material/assignment/document/OCR/semantic operations; C2 candidate real-model/full-runtime validation remains pending.`)

// The backend-only Docker toolchain embeds test goldens. The root fixture stays
// authoritative, and changing either copy alone must block the normal gate.
assert.deepEqual(readFileSync('backend/internal/assignments/testdata/assignment-digest-cases.json'),
  readFileSync('docs/contracts/fixtures/assignment-digest-cases.json'), 'AT-SC-06 backend golden copy must match the frozen single source')

await validateDocumentIntegration()
