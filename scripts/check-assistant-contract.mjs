import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import SwaggerParser from '@apidevtools/swagger-parser'

const dir = resolve('docs/contracts')
const schemas = resolve(dir, 'schemas')
const head = 'https://campusclaw.invalid/contracts/v1/'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const ajv = addFormats(new Ajv2020({ strict: false }))
for (const name of readdirSync(schemas).filter(name => name.endsWith('.schema.json'))) {
  ajv.addSchema(read(resolve(schemas, name)))
}
const source = read(resolve(dir, 'assistant-v1/assistant.schema.json'))
ajv.addSchema(source)
const api = await SwaggerParser.dereference(resolve(dir, 'assistant-v1/openapi.json'), {
  resolve: {
    http: false,
    projectContract: {
      order: 1,
      canRead: ({url}) => url.startsWith(head),
      read: ({url}) => {
        const name = url.slice(head.length)
        assert.match(name, /^[a-zA-Z0-9.-]+\.schema\.json$/)
        return readFileSync(resolve(schemas, name), 'utf8')
      },
    },
  },
})
const paths = api.paths
const base = '/api/v1/conversations'
const post = paths[base+'/{id}/messages'].post
const cancel = paths[base+'/{id}/turns/{turn_id}/cancel'].post
const get = paths[base+'/{id}/turns/{turn_id}'].get
const events = post.responses[200].content['text/event-stream']['x-event-data']
const normal = (operation, status) => operation.responses[status].content['application/json'].schema
const checks = [
  ['message', post.requestBody.content['application/json'].schema, {client_message_id:'message-fixture-1',content:'问题'}, {client_message_id:'message-fixture-1',content:'\n'}],
  ['message', post.requestBody.content['application/json'].schema,
    {client_message_id:'mistake-question-1',content:'我卡在通分这一步。',personal:true,mistake_source:{submission_id:'2',publication_version:3,criterion_id:'1'}},
    {client_message_id:'mistake-question-1',content:'我卡在通分这一步。',personal:false,mistake_source:{submission_id:'2',publication_version:3,criterion_id:'1'}}],
  ['message', post.requestBody.content['application/json'].schema,
    {client_message_id:'message-fixture-2',content:'笔记里的例子',personal:true,sources:[{kind:'personal',id:'1'},{kind:'text',id:'1'}]},
    {client_message_id:'message-fixture-2',content:'笔记里的例子',personal:false,sources:[{kind:'personal',id:'1'}]}],
  ['created', normal(paths[base].post,201), {conversation_id:'1'}, {conversation_id:'0'}],
  ['turn', normal(get,200), {turn_id:'2',conversation_id:'1',status:'completed',text:'正文',last_seq:1,version:3,error:null,updated_at:'2026-11-23T05:00:00.000Z'},
    {turn_id:'2',conversation_id:'1',status:'partial',text:'正文',last_seq:1,version:3,error:null,updated_at:'2026-11-23T05:00:00.000Z'}],
  ['cancel_requested', normal(cancel,202), {turn_id:'2',status:'cancel_requested'}, {turn_id:'2',status:'completed'}],
  ['cancelled', normal(cancel,200), {turn_id:'2',status:'cancelled'}, {turn_id:'2',status:'cancel_requested'}],
  ['meta', events.meta, {request_id:'a'.repeat(32),turn_id:'2',conversation_id:'1',assistant_version:1,citations:[],skill:null},
    {request_id:'a'.repeat(32),turn_id:'2',conversation_id:'1',assistant_version:1,skill:null}],
  ['token', events.token, {turn_id:'2',seq:1,text:'正文'}, {turn_id:'2',seq:0,text:'正文'}],
  ['done', events.done, {turn_id:'2',status:'completed',usage:null,usage_unavailable_reason:'provider_unavailable',duration_ms:1},
    {turn_id:'2',status:'completed',usage:null,usage_unavailable_reason:null,duration_ms:1}],
  ['stream_error', events.error, {turn_id:'2',code:'CANCELLED',message:'已取消',retryable:false},
    {turn_id:'2',code:'CANCELLED',message:'已取消',retryable:false,usage:null}],
  ['error', normal(post,409), {request_id:'a'.repeat(32),error:{code:'TURN_EXISTS',message:'已存在',fields:[],details:{turn_id:'2',turn_url:base+'/1/turns/2'}}},
    {request_id:'a'.repeat(32),error:{code:'TURN_EXISTS',message:'已存在',fields:[],details:null}}],
]
for (const [name,resolved,valid,invalid] of checks) {
  const independent = ajv.compile({ $ref: source.$id+'#/$defs/'+name })
  const documentSchema = JSON.parse(JSON.stringify(resolved, (key,value) => key==='$id'||key==='$schema'?undefined:value))
  const fromOpenAPI = ajv.compile(documentSchema)
  for (const validator of [independent,fromOpenAPI]) {
    assert.equal(validator(valid),true,name+': '+JSON.stringify(validator.errors))
    assert.equal(validator(invalid),false,name)
  }
}
console.log(`07A: ${checks.length} positive and ${checks.length} negative fixtures agree in both schemas`)
