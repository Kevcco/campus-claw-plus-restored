import test from 'node:test'
import assert from 'node:assert/strict'
import {parsePersonalModel} from '../src/learning/personal-model-contracts.ts'
import {workspaceClient} from '../src/learning/workspace.ts'
const row={purpose:'chat',version:1,endpoint:'https://provider.example/v1',model:'model',has_key:true,enabled:false,test_state:'untested',dimensions:0,compatible:true}
test('PMC metadata rejects key echo, ciphertext and malformed versions',()=>{
 assert.deepEqual(parsePersonalModel(row),row)
 for(const bad of [{...row,api_key:'must-not-be-returned'},{...row,credential:'ciphertext'},{...row,version:-1},{...row,purpose:'other'},{...row,dimensions:-1}])assert.throws(()=>parsePersonalModel(bad))
})
test('PMC saving is exactly one save request and cannot implicitly test or enable',async()=>{
 const calls=[];const api=workspaceClient(async(path,options)=>{calls.push({path,options});return row})
 const signal=new AbortController().signal
 const saved=await api.saveModel({purpose:'chat',version:0,endpoint:row.endpoint,model:'model',api_key:'private-fixture'},signal)
 assert.equal(saved.enabled,false);assert.equal(calls.length,1);assert.equal(calls[0].path,'/api/v1/learning-workspace/models');assert.equal(calls[0].options.method,'PUT');assert.equal(calls[0].options.signal,signal)
})
test('PMC each explicit test receives a new marker and preserves config version',async()=>{
 const calls=[];const api=workspaceClient(async(path,options)=>{calls.push({path,options});return row})
 const signal=new AbortController().signal
 await api.modelAction(row,'test',signal);await api.modelAction(row,'test',signal)
 assert.notEqual(calls[0].options.body.request_id,calls[1].options.body.request_id)
 for(const c of calls){assert.match(c.options.body.request_id,/^[a-f0-9]{32}$/);assert.equal(c.options.body.version,1);assert.equal(c.path,'/api/v1/learning-workspace/models/chat/test')}
})
