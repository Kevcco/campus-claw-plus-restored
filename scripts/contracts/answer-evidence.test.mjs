import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const folder='docs/contracts/answer-evidence-v1/'
test('EL-02 closed correction request, roles and answer version: schema and OpenAPI agree',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json'))
 const api=await SwaggerParser.dereference(folder+'openapi.json',{resolve:{http:false}})
 const path=api.paths['/api/v1/learning-workspace/{conversation}/{turn}/evidence']
 const direct=new Ajv2020().compile(schema.$defs.CorrectionRequest),linked=new Ajv2020().compile(path.put.requestBody.content['application/json'].schema)
 const good={answer_sha256:'a'.repeat(64),reason:'依据缺失',correction:'请核对条件',version:0,state:'pending'}
 for(const value of [good,{...good,user_id:'2'},{...good,class_id:'2'},{...good,role:'teacher'},{...good,version:-1},{...good,state:'approved'},{...good,reason:''},{...good,answer_sha256:'bad'}]){assert.equal(linked(value),direct(value));assert.equal(linked(value),value===good)}
 const response=new Ajv2020().compile(path.get.responses['200'].content['application/json'].schema)
 assert.ok(response(null));assert.ok(response({sources:[],source_sha256:good.answer_sha256,answer_sha256:good.answer_sha256,correction:null}))
 assert.equal(response({sources:[],source_sha256:'bad',answer_sha256:good.answer_sha256,correction:null}),false)
})
