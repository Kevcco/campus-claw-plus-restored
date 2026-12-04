import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
test('CTE four demo aliases use closed schema and the ordinary authentication response',async()=>{
 const base='docs/contracts/local-demo-login-v1/',s=JSON.parse(readFileSync(base+'schema.json'))
 const api=await SwaggerParser.dereference(base+'openapi.json',{resolve:{http:false,identity:{order:1,canRead:/^https:\/\/campusclaw\.invalid\/contracts\/v1\/[A-Za-z]+\.schema\.json$/,read:file=>readFileSync('docs/contracts/schemas/'+file.url.split('/').at(-1),'utf8')}}})
 const ajv=addFormats(new Ajv2020({strict:false})),local=ajv.compile(s.$defs.Login),expanded=ajv.compile(api.paths['/api/v1/auth/demo-login'].post.requestBody.content['application/json'].schema)
 for(const input of [{alias:'student',remember_device:false},{alias:'teacher-b',remember_device:true},{alias:'admin',remember_device:false},{alias:'student'},{alias:'student',remember_device:false,class_id:'2'},{alias:'student',remember_device:'false'}]){
  assert.equal(local(input),expanded(input));assert.equal(local(input),input.alias!=='admin'&&typeof input.remember_device==='boolean'&&!('class_id'in input))
 }
 assert.deepEqual(api.paths['/api/v1/auth/demo-options'].get.responses['200'].content['application/json'].schema,s.$defs.Options)
 assert.ok(api.paths['/api/v1/auth/demo-login'].post.responses['200'].content['application/json'].schema.properties.principal)
})
