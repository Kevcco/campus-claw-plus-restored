import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuthClient} from '../src/auth/client.ts'
import {parseDeviceSessions} from '../src/auth/session-policy.ts'
const sid='a'.repeat(32),other='b'.repeat(32)
const principal={user_id:'1',role:'teacher',class_id:'1',session_id:sid,session_version:1,expires_at:'2030-01-01T00:15:00.000Z'}
const login={access_token:'private-test-access',token_type:'Bearer',expires_in:900,principal}
const row=(id=sid)=>({id,current:id===sid,mode:'session',device:'Firefox · Windows',created_at:'2030-01-01T00:00:00Z',last_rotated_at:'2030-01-01T00:00:00Z',idle_expires_at:'2030-01-01T08:00:00Z',absolute_expires_at:'2030-01-01T08:00:00Z'})
const list=()=>({as_of:'2030-01-01T00:01:00Z',items:[row(),row(other)],current:row(),page:1,page_size:20,total:2})
test('SM-01 explicit login option preserves old callers and private credential handling',async()=>{
 for(const remember of [undefined,false,true]){
  const calls=[],client=createAuthClient(async(path,options)=>{calls.push([path,options]);return Response.json(path.endsWith('/csrf')?{csrf_token:'c'.repeat(32)}:login)})
  await client.login('name','test-password',remember)
  assert.equal(calls[0][0],'/api/v1/auth/'+(remember===undefined?'login':'login-with-options'))
  assert.deepEqual(JSON.parse(calls[0][1].body),remember===undefined?{username:'name',password:'test-password'}:{username:'name',password:'test-password',remember_device:remember})
  assert.doesNotMatch(JSON.stringify(client.snapshot()),/private-test-access|test-password/)
 }
})
test('SM-02 session view rejects secret fields, duplicate IDs and fake current session',()=>{
 assert.equal(parseDeviceSessions(list(),sid).items.length,2)
 for(const v of [{...list(),refresh_hash:'secret'},{...list(),items:[row(),row()]},{...list(),items:[{...row(),current:false}]},{...list(),items:[{...row(),idle_expires_at:'2030-01-02T00:00:00Z'}]}])assert.throws(()=>parseDeviceSessions(v,sid))
})
test('SM-02 revoke carries current bearer and CSRF; errors do not silently retry or sign out',async()=>{
 const calls=[];let revokeCount=0
 const client=createAuthClient(async(path,options)=>{
  calls.push([path,options])
  if(path.endsWith('/csrf'))return Response.json({csrf_token:'c'.repeat(32)})
  if(path.endsWith('/sessions'))return Response.json(list())
  if(path.endsWith('/revoke-other-sessions')){revokeCount++;return Response.json({error:{code:'FORBIDDEN',message:'rejected',fields:[],details:null},request_id:'d'.repeat(32)},{status:403})}
  return Response.json(login)
 })
 await client.login('name','test-password',false);await client.deviceSessions();await assert.rejects(()=>client.revokeOtherSessions('wrong'))
 const req=calls.at(-1)[1];assert.equal(req.headers.Authorization,'Bearer private-test-access');assert.equal(req.headers['X-CSRF-Token'],'c'.repeat(32));assert.equal(req.credentials,'same-origin');assert.equal(revokeCount,1);assert.equal(client.snapshot().phase,'authenticated')
})


test('SM-02 later pages retain current policy and reject mismatched pagination',()=>{
 const v={...list(),items:[row(other)],page:8,total:141}
 assert.equal(parseDeviceSessions(v,sid,8).total,141)
 for(const bad of [{...v,page:1},{...v,page_size:100},{...v,current:row(other)},{...v,items:[row()]},{...v,total:142}])assert.throws(()=>parseDeviceSessions(bad,sid,8))
 assert.throws(()=>parseDeviceSessions(v,sid,1))
})
