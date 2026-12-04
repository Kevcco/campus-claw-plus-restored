import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const json=p=>JSON.parse(readFileSync(p)),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
export const semanticOperations=[['GET','/api/v1/document-index'],['POST','/api/v1/document-index/rebuilds']]
export const semanticKeys=['MODEL_GATEWAY_URL','MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_BASE_URL','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_SERVICE_EMBEDDING_MODEL','MODEL_SERVICE_BUDGET_CURRENCY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT','MODEL_BUDGET_EXPECTED_IDENTITY']
export function runtimeSemanticReference(value){
 if(Array.isArray(value))return value.map(runtimeSemanticReference)
 if(!value||typeof value!=='object')return value
 return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,key==='$ref'&&typeof v==='string'?v.startsWith('https://campusclaw.invalid/contracts/v1/')?'./schemas/'+v.split('/v1/')[1]:v.startsWith('https://campusclaw.invalid/contracts/semantic/public-v1.schema.json')?'./semantic-v1/SemanticPublic.schema.json'+v.slice(v.indexOf('#')):v:runtimeSemanticReference(v)]))
}
export function currentSemanticOperations(){
 const activation=json('docs/contracts/semantic-runtime-activation.json'),filePath='docs/contracts/semantic-v1/openapi.public.json'
 assert.equal(activation.runtime_activation,true);assert.equal(sha(filePath),activation.component_contracts[filePath])
 const result={}
 for(const[path,item]of Object.entries(json(filePath).paths))for(const[method,frozen]of Object.entries(item)){
  const op=runtimeSemanticReference(frozen)
  if(path==='/api/v1/document-search'){
   for(const[key,value]of Object.entries(activation.keyword_operation_baseline))if(key.startsWith('x-')&&!(key in op))op[key]=structuredClone(value)
   op.parameters.find(p=>p.name==='q')['x-normalization']=structuredClone(activation.keyword_operation_baseline.parameters.find(p=>p.name==='q')['x-normalization'])
  }
  Object.assign(op,{'x-contract-status':'current','x-runtime-activation':true,'x-owner-change':'04E','x-spec-change':'openspec/changes/2026-11-13-materials-document-intelligence','x-budget-ms':op['x-total-budget-ms']})
  result[path]??={};result[path][method]=op
 }
 return result
}
export function validateSemanticRuntimeOperations(api){
 const expected=currentSemanticOperations()
 for(const[path,item]of Object.entries(expected))assert.deepEqual(api.paths[path],item,'Semantic mode/auth/response/budget contract drift: '+path)
}
export function semanticLegacyRegistryView(register){
 currentSemanticOperations()
 assert.equal(register.operations.filter(o=>o.status==='current').length,37,'Exact current C2 operation count')
 for(const[method,path]of semanticOperations){
  const rows=register.operations.filter(o=>o.method===method&&o.path===path)
  assert.deepEqual(rows,[{method,path,status:'current',owner:'04E',introduced_by:'openspec/changes/2026-11-13-materials-document-intelligence'}],'Exact semantic registry entry before legacy projection')
 }
 const copy=structuredClone(register)
 copy.operations=copy.operations.filter(o=>!semanticOperations.some(([m,p])=>o.method===m&&o.path===p))
 assert.equal(copy.operations.filter(o=>o.status==='current').length,35)
 return copy
}
// Prove the complete C2 graph before projecting the unchanged keyword branch
// into the original A/B assertions. New modes never bypass their own checks.
export function semanticLegacyInvariantView(api){
 validateSemanticRuntimeOperations(api)
 const copy=structuredClone(api)
 copy.paths['/api/v1/document-search'].get=json('docs/contracts/semantic-runtime-activation.json').keyword_operation_baseline
 return copy
}
