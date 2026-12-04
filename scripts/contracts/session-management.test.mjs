import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
test('SM-01/02 independent closed contracts require explicit policy and password',async()=>{
 const base='docs/contracts/session-management-v1/',s=JSON.parse(readFileSync(base+'schema.json')),api=await SwaggerParser.dereference(base+'openapi.json',{resolve:{http:false,identity:{order:1,canRead:/^https:\/\/campusclaw\.invalid\/contracts\/v1\/(?:AuthSession|Principal|ID|Timestamp)\.schema\.json$/,read:file=>readFileSync('docs/contracts/schemas/'+file.url.split('/').at(-1),'utf8')}}}),ajv=addFormats(new Ajv2020({strict:false}))
 const login=ajv.compile(s.$defs.LoginOptions),revoke=ajv.compile(s.$defs.RevokeOthers)
 for(const remember_device of [false,true])assert.ok(login({username:'老师',password:'密码',remember_device}))
 for(const x of [{username:'u',password:'p'},{username:'u',password:'p',remember_device:'true'},{username:'u',password:'p',remember_device:true,user_id:'2'}])assert.equal(login(x),false)
 assert.ok(revoke({password:'p'}));for(const x of [{},{password:'p',user_id:'2'},{password:''}])assert.equal(revoke(x),false)
 const operation=api.paths['/api/v1/auth/revoke-other-sessions'].post
 assert.deepEqual(operation.security,[{bearerAuth:[],refreshCookie:[]}]);assert.equal(operation.responses['204'].content,undefined)
 assert.deepEqual(api.paths['/api/v1/auth/login-with-options'].post.requestBody.content['application/json'].schema,s.$defs.LoginOptions)
})


test('SM-02 bounded pagination has an explicit total and current session on every page',()=>{
 const schema=JSON.parse(readFileSync('docs/contracts/session-management-v1/schema.json')),ajv=addFormats(new Ajv2020({strict:false}));ajv.addSchema(schema)
 const validate=ajv.getSchema(schema.$id+'#/$defs/Sessions')
 const current={id:'a'.repeat(32),current:true,mode:'legacy',device:'历史设备',created_at:null,last_rotated_at:null,idle_expires_at:'2030-01-02T00:00:00Z',absolute_expires_at:'2030-01-02T00:00:00Z'}
 const response={as_of:'2030-01-01T00:00:00Z',current,items:[],page:9,page_size:20,total:148}
 assert.ok(validate(response))
 for(const bad of [{...response,refresh_hash:'secret'},{...response,page:0},{...response,page_size:100},{...response,current:{...current,refresh_hash:'secret'}},{...response,items:Array(21).fill(current)}])assert.equal(validate(bad),false)
})
