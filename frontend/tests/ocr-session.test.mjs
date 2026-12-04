import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthClient } from '../src/auth/client.ts'
import { createOCRSession } from '../src/ocr/session.ts'
const id='9223372036854775807',rid='a'.repeat(32)
const principal=(role='teacher')=>({user_id:'1',class_id:'2',role,session_id:'b'.repeat(32),session_version:1,expires_at:'2030-01-01T00:00:00.000Z'})
const json=(value,status=200,headers={})=>Response.json(value,{status,headers})
const session=(token='private-test-access',role='teacher')=>json({access_token:token,token_type:'Bearer',expires_in:900,principal:principal(role)})
const csrf=()=>json({csrf_token:'c'.repeat(32)})
const error=(status,code)=>json({error:{code,message:'controlled fixture',fields:[],details:null},request_id:rid},status)
const status={document_id:id,title:'课堂扫描',format:'png',original_version:1,original_status:'needs_ocr',page_count:1,status:'idle',latest_revision:null,published_revision:null,attempts:0,failure_reason:null,can_start:true,can_retry:false}
function fixture(responses,role='teacher'){
 const calls=[];const replies=[session(undefined,role),csrf(),...responses]
 const auth=createOCRSession(async(path,init)=>{calls.push({path,...init});assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');const next=replies.shift();assert.ok(next,'unexpected call');return typeof next==='function'?next():next})
 return {auth,calls}
}
test('DI-SC-18/19 session-bound OCR uses private bearer, real empty POST and closed conflict errors',async()=>{
 const {auth,calls}=fixture([json({document_id:id,status:'accepted'},202),error(409,'CONFLICT')]);await auth.login('teacher','fixture')
 await auth.extension.action(id,'start');const call=calls[2];assert.equal(call.method,'POST');assert.equal(call.body,undefined);assert.equal(call.headers['Content-Type'],undefined);assert.equal(call.headers.Authorization,'Bearer private-test-access')
 await assert.rejects(auth.extension.action(id,'retry'),e=>e.status===409)
 assert.doesNotMatch(JSON.stringify(auth.snapshot()),/private-test-access|cccccccc/)
 const student=fixture([],'student');await student.auth.login('student','fixture');await assert.rejects(student.auth.extension.source(id));assert.equal(student.calls.length,2)
})
test('DI-SC-18 a write 401 recovers identity but never automatically replays the original review',async()=>{
 const {auth,calls}=fixture([error(401,'UNAUTHENTICATED'),csrf(),session('rotated-private'),csrf(),json(principal())]);await auth.login('teacher','fixture')
 await assert.rejects(auth.extension.review(id,{base_revision:1,acknowledged:true,pages:[{page:1,text:'核对😀'}]},'original-review-key01'),e=>e.status===401)
 const writes=calls.filter(c=>c.path.endsWith('/ocr-reviews'));assert.equal(writes.length,1);assert.equal(writes[0].headers['Idempotency-Key'],'original-review-key01');assert.equal(auth.snapshot().phase,'authenticated')
})
test('DI-SC-18 private reads recover once and stale context cannot deliver an old OCR response',async()=>{
 const {auth,calls}=fixture([error(401,'UNAUTHENTICATED'),csrf(),session('rotated-private'),csrf(),json(principal()),json(status)]);await auth.login('teacher','fixture');assert.deepEqual(await auth.extension.status(id),status)
 assert.deepEqual(calls.filter(c=>c.path.endsWith('/ocr')).map(c=>c.headers.Authorization),['Bearer private-test-access','Bearer rotated-private'])
 let release;const old=fixture([()=>new Promise(r=>{release=r})]);await old.auth.login('teacher','fixture');const pending=old.auth.extension.status(id);await new Promise(r=>setTimeout(r,0));old.auth.clear();release(json(status));await assert.rejects(pending);assert.equal(old.auth.snapshot().phase,'anonymous')
})
test('DI-SC-19 explicit transport refuses external/normalized escape paths and invalid byte budgets before fetching',async()=>{
 let calls=0;const responses=[session(),csrf()];const auth=createAuthClient(async()=>{calls++;return responses.shift()},undefined,(request,role)=>({request,role}));await auth.login('teacher','fixture')
 for(const path of ['https://external.invalid/api/v1/x','//external.invalid/api/v1/x','/api/v1/../../x','/api/v1/x#private'])await assert.rejects(auth.extension.request(path,{method:'GET',success:200,maximum:10}))
 for(const maximum of [0,-1,Infinity,26*1048576+1])await assert.rejects(auth.extension.request('/api/v1/x',{method:'GET',success:200,maximum}))
 assert.equal(calls,2);assert.equal(auth.extension.role(),'teacher')
})
test('DI-SC-02/18 original download extension keeps PNG/JPEG bytes and rejects mismatched attachment identity',async()=>{
 const image=(type,extension)=>new Response(new Uint8Array([0,255,128,65]),{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename="document-${id}.${extension}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
 const {auth,calls}=fixture([image('image/png','png'),image('image/jpeg','jpg'),image('image/jpeg','png')]);await auth.login('teacher','fixture')
 for(const type of ['image/png','image/jpeg']){const blob=await auth.extension.downloadOriginal(id);assert.equal(blob.type,type);assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[0,255,128,65])}
 await assert.rejects(auth.extension.downloadOriginal(id));assert.equal(calls.length,5)
})
