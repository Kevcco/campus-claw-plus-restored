import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const folder='docs/contracts/personal-model-v1/'
test('PMC-01/02 schema and OpenAPI reject ownership and malformed configuration',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json'))
 const api=await SwaggerParser.dereference(folder+'openapi.json',{resolve:{http:false}})
 const base='/api/v1/learning-workspace/models'
 const good={purpose:'chat',version:0,endpoint:'https://provider.example/v1',model:'model',api_key:'synthetic-fixture-value'}
 for(const definition of [schema.$defs.Save,api.paths[base].put.requestBody.content['application/json'].schema]){
  const validate=new Ajv2020().compile(definition)
  assert.ok(validate(good))
  for(const data of [{...good,user_id:'1'},{...good,role:'teacher'},{...good,class_id:'1'},{...good,version:-1},{...good,purpose:'all'},{...good,endpoint:'http://provider.example/v1'},{...good,api_key:'line\nbreak'},{...good,model:''}])assert.equal(validate(data),false)
 }
 const meta={purpose:'chat',version:1,endpoint:good.endpoint,model:'model',has_key:true,enabled:false,test_state:'untested',dimensions:0,compatible:true}
 for(const definition of [schema.$defs.Model,api.paths[base].put.responses[200].content['application/json'].schema]){
  const validate=new Ajv2020().compile(definition);assert.ok(validate(meta));assert.equal(validate({...meta,api_key:good.api_key}),false);assert.equal(validate({...meta,credential:'ciphertext'}),false)
 }
 assert.equal(Object.keys(api.paths).length,5)
})
