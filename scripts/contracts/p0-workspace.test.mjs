import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const folder='docs/contracts/learning-workspace-v2/'
test('个人笔记列表仅返回摘要，详情才包含正文，身份取自会话', async () => {
  const api = await SwaggerParser.dereference(folder+'openapi.json')
  const collection = api.paths['/api/v1/learning-workspace/personal-materials']
  const detail = api.paths['/api/v1/learning-workspace/personal-materials/{id}'].get
  const compile = (content) => {
    // Dereferencing may inline the same shared ID schema in two properties.
    const schema = JSON.stringify(content['application/json'].schema, (key,value) => key === '$id' ? undefined : value)
    return new Ajv2020({strict:false}).compile(JSON.parse(schema))
  }
  const upload = compile(collection.post.requestBody.content)
  const list = compile(collection.get.responses[200].content)
  const read = compile(detail.responses[200].content)
  const note = {id:'1', name:'我的笔记.md'}
  assert(upload({name:note.name, data:'YWJj'}))
  assert(!upload({name:note.name, data:'YWJj', user_id:'2'}))
  assert(list({items:[note]}))
  assert(!list({items:[{...note,text:'正文'}]}))
  assert(read({...note,text:'正文'}))
  assert(!read({...note,text:''}))
})
test('SP/GW P0 closed request contracts agree through schema and OpenAPI references',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json'))
 const api=await SwaggerParser.dereference(folder+'openapi.json')
 const examples={Profile:{version:0,prompt:'',grade:'',progress:'',topics:'',skills:[],tools:[]},SkillTrial:{request_id:'10000000-0000-4000-8000-000000000001',skill_id:'a'.repeat(32),version:1,question:'问题'},FeedbackRead:{submission_id:'1',publication_version:2}}
 for(const [path,method,name] of [['profile','put','Profile'],['skills/trial','post','SkillTrial'],['feedback/read','post','FeedbackRead']]){
  const one=new Ajv2020().compile(schema.$defs[name]),two=new Ajv2020().compile(api.paths['/api/v1/learning-workspace/'+path][method].requestBody.content['application/json'].schema)
  const good=examples[name]
  for(const value of [good,{...good,user_id:'another-user'},{...good,class_id:'another-class'},{...good,role:'teacher'},{}]){assert.equal(one(value),two(value));assert.equal(one(value),value===good)}
 }
})

test('GW-01 page preview response has closed bounded fields on both schema paths',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json')),api=await SwaggerParser.dereference(folder+'openapi.json')
 const direct=new Ajv2020().compile(schema.$defs.FilePreview),linked=new Ajv2020().compile(api.paths['/api/v1/assignment-files/{id}/preview'].get.responses['200'].content['application/json'].schema)
 const good={file_id:'a'.repeat(32),original_sha256:'b'.repeat(64),page:1,total_pages:2,sha256:'c'.repeat(64),png_base64:'cG5n'}
 for(const value of [good,{...good,page:0},{...good,total_pages:13},{...good,original_sha256:'wrong'},{...good,user_id:'other'}]){assert.equal(direct(value),linked(value));assert.equal(direct(value),value===good)}
})
