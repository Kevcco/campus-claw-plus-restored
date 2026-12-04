import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const folder='docs/contracts/learning-agent-v3/'
test('EMC AE GRS closed requests reject caller supplied ownership and roles',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json'))
 const api=await SwaggerParser.dereference(folder+'openapi.json',{resolve:{http:false}})
 const examples={ConnectionSave:{id:'a'.repeat(32),version:0,name:'文档查询',endpoint:'https://example.com/mcp',credential:{mode:'none',header:'',secret:''}},ConnectionAction:{version:1,selected:['lookup'],enabled:true},NoteCorrection:{original:'通分',topic:'异分母通分',evidence:'需要练习',version:0},Consent:{connection_id:'a'.repeat(32),version:1,catalogue:'b'.repeat(64),digest:'c'.repeat(64),tool:'lookup',arguments:{q:'hello'},approved:true,name:'查询',endpoint:'https://example.com/mcp'}}
 let count=0
 for(const item of Object.values(api.paths))for(const op of Object.values(item)){
  if(!op.requestBody)continue
  const linked=new Ajv2020().compile(op.requestBody.content['application/json'].schema)
  const name=Object.keys(examples).find(k=>JSON.stringify(schema.$defs[k])===JSON.stringify(op.requestBody.content['application/json'].schema));assert.ok(name)
  const direct=new Ajv2020().compile(schema.$defs[name]),good=examples[name]
  for(const value of [good,{...good,user_id:'2'},{...good,class_id:'2'},{...good,role:'teacher'},{}]){assert.equal(linked(value),direct(value));assert.equal(linked(value),value===good)}count++
 }
 assert.equal(count,6)
})
