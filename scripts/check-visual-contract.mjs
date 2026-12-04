import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const dir='docs/contracts/visual-grading-v1/'
await SwaggerParser.validate(dir+'openapi.json',{resolve:{http:false}})
const schema=JSON.parse(readFileSync(dir+'schema.json'))
const ajv=new Ajv2020({strict:true});ajv.addSchema(schema)
const settings=ajv.getSchema(schema.$id+'#/$defs/Settings')
assert.ok(settings({mode:'vision',version:1,available:true,auto_available:false}))
assert.equal(settings({mode:'unlimited',version:1,available:true,auto_available:true}),false)
const update=ajv.getSchema(schema.$id+'#/$defs/Update')
assert.ok(update({mode:'ocr',expected_version:0}))
for(const row of [{mode:'vision',expected_version:-1},{mode:'vision',expected_version:0,class_id:'2'}])assert.equal(update(row),false)
const report=ajv.getSchema(schema.$id+'#/$defs/ReportReply')
assert.ok(report({report:null}))
const sample={model:'qwen3-vl-plus',mode:'vision',status:'manual_review',reason:'看不清',transcription:'',pages:[],evidence:[],usage:null}
assert.ok(report({report:sample}))
assert.equal(report({report:{...sample,model:'text-only'}}),false)
const profile=JSON.parse(readFileSync('docs/contracts/assistant-v1/qwen3-vl-plus.profile.json'))
assert.equal(profile.reserve_micro_cny,Math.ceil((profile.max_input*profile.input_units_per_million+profile.max_output*profile.output_units_per_million)/1000000))
assert.equal(profile.total_deadline_seconds,60)
assert.equal(profile.max_pages,12)
console.log('Optional visual OpenAPI, closed schemas and budget arithmetic passed')
// VI-04: the exact same fixtures must pass/fail both standalone and dereferenced contracts.
const api=await SwaggerParser.dereference(dir+'openapi.json',{resolve:{http:false}})
const endpoint=api.paths['/api/v1/assignment-files/{id}/transcription']
for(const [name,definition,fixtures] of [
 ['Transcription',endpoint.get.responses['200'].content['application/json'].schema,[
  [{state:'succeeded',version:2,text:'376÷100=37.6',model_text:'376÷100=37.6',reason:'',editable:true,available:true},true],
  [{state:'none',version:0,text:'',model_text:'',reason:'',editable:false,available:false},true],
  [{state:'running',version:1,text:'',model_text:'',reason:'',editable:true,available:true,attempt_id:'private'},false],
  [{state:'succeeded',version:2,text:'字'.repeat(20001),model_text:'',reason:'',editable:true,available:true},false]]],
 ['TranscriptionEdit',endpoint.put.requestBody.content['application/json'].schema,[[{version:2,text:'1+1=3'},true],[{version:0,text:'x'},false],[{version:2,text:'x',class_id:'1'},false]]],
 ['TranscriptionStart',endpoint.post.requestBody.content['application/json'].schema,[[{},true],[{retry:true},false]]]
]){
 const standalone=ajv.getSchema(schema.$id+'#/$defs/'+name),deref=new Ajv2020({strict:true}).compile(definition)
 for(const [value,valid] of fixtures){assert.equal(standalone(value),valid);assert.equal(deref(value),valid)}
}
console.log('VI-04 transcription closed schemas and both OpenAPI paths passed')
