import test from 'node:test'
import assert from 'node:assert/strict'
import {createSemanticSession} from '../src/semantic/session.ts'
import {createOCRSession} from '../src/ocr/session.ts'
import {parseSearch,parseStatus,parseAccepted,profileId} from '../src/semantic/contracts.ts'

const rid='a'.repeat(32),version='b'.repeat(64),id='9223372036854775807'
const principal=()=>({user_id:'1',class_id:'2',role:'teacher',session_id:'c'.repeat(32),session_version:1,expires_at:'2030-01-01T00:00:00.000Z'})
const json=(v,status=200,extra={})=>Response.json(v,{status,headers:{'X-Request-ID':rid,'Cache-Control':'no-store',...extra}})
const login=(token='private-semantic-fixture',role='teacher')=>json({access_token:token,token_type:'Bearer',expires_in:900,principal:{...principal(),role}})
const csrf=()=>json({csrf_token:'d'.repeat(32)})
const error=(status,code,extra={})=>json({error:{code,message:'private provider text never shown',fields:[],details:null},request_id:rid},status,extra)
const parsed=()=>({document_id:id,chunk_id:'2',document_version:1,title:'课程😀',location:{kind:'pdf_page',unit:1,char_start:0,char_end:2},quote:'课😀',url:'/api/v1/documents/'+id})
const reviewed=()=>({document_id:'3',title:'核对扫描',revision:2,page:1,char_start:0,char_end:3,quote:'核对😀',url:'/api/v1/documents/3/ocr-revisions/2'})
const search=(mode='hybrid',items=[reviewed(),parsed()])=>({mode,index_version:version,items})
const status=(job=null)=>({state:'empty',index_version:null,profile_id:profileId,job})
const job=(state='failed')=>({job_id:id,state,processed:1,total:2,failure_reason:'worker_interrupted',can_retry:true})
const accepted=()=>({job_id:id,status:'accepted',status_url:'/api/v1/document-index?job_id='+id})
const receipt=()=>json(accepted(),202,{Location:accepted().status_url})
function fixture(responses=[],role='teacher',factory=createSemanticSession){
 const calls=[],replies=[login(undefined,role),csrf(),...responses]
 const auth=factory(async(path,init)=>{calls.push({path,...init});const r=replies.shift();assert.ok(r,'unexpected session call');return typeof r==='function'?r(path,init):r})
 return {auth,calls,login:()=>auth.login('teacher','fixture')}
}

test('DI-SC-20/22 semantic citation union keeps server rank and both protected source identities',()=>{
 const result=parseSearch(search(),'hybrid');assert.deepEqual(result.items.map(m=>m.source),['ocr','document']);assert.equal(result.items[0].citation.revision,2)
 for(const mutate of [s=>s.mode='vector',s=>s.index_version=null,s=>s.extra=true,s=>s.items.push({...s.items[0]}),s=>s.items[0].url='https://external.invalid/private',s=>s.items[0].char_end=4,s=>s.items[1].document_version=2,s=>s.items[1].location.char_start=1]){
  const s=search();mutate(s);assert.throws(()=>parseSearch(s,'hybrid'))
 }
 assert.throws(()=>parseSearch(search('hybrid',Array.from({length:5},(_,i)=>({...parsed(),chunk_id:String(i+1)}))),'hybrid'))
 assert.deepEqual(parseSearch(search('vector',[]),'vector').items,[])
})

test('DI-SC-23 status, original202, nullable fields and failed retry permission stay strict',()=>{
 assert.deepEqual(parseStatus(status()),status());assert.equal(parseStatus(status(job()),id).job.can_retry,true)
 assert.deepEqual(parseAccepted(accepted()),accepted())
 for(const mutate of [s=>s.profile_id='f'.repeat(64),s=>s.index_version=version,s=>s.state='ready',s=>s.job=job('succeeded'),s=>s.job={...job(),processed:3},s=>s.job={...job(),can_retry:1},s=>s.job={...job(),failure_reason:null},s=>s.job={...job('running'),failure_reason:null},s=>s.unexpected=true]){
  const s=status();mutate(s);assert.throws(()=>parseStatus(s))
 }
 assert.throws(()=>parseStatus(status(),id));assert.throws(()=>parseStatus(status(job()),'1'))
 for(const status_url of ['https://external.invalid/'+id,'/api/v1/document-index?job_id=1'])assert.throws(()=>parseAccepted({...accepted(),status_url}))
 const ready={state:'ready',index_version:version,profile_id:profileId,job:{...job('succeeded'),processed:2,total:2,failure_reason:null,can_retry:false}};parseStatus(ready)
})

test('DI-SC-22/24 fixed queries preserve literal Unicode and private bearer; malformed inputs and student writes never fetch',async()=>{
 const f=fixture([json(search())]);await f.login();await f.auth.semantic.search(' \u0085课%_😀\u0085 ','hybrid')
 const call=f.calls[2],url=new URL(call.path,'https://campus.invalid');assert.equal(url.pathname,'/api/v1/document-search');assert.equal(url.searchParams.get('q'),'课%_😀');assert.equal(url.searchParams.get('top_k'),'4')
 assert.equal(call.headers.Authorization,'Bearer private-semantic-fixture');assert.equal(call.credentials,'same-origin');assert.equal(call.redirect,'error');assert.equal(call.cache,'no-store')
 for(const [q,m]of [['','hybrid'],['x\u0000','vector'],['题'.repeat(2001),'hybrid'],['x','keyword']])await assert.rejects(f.auth.semantic.search(q,m),e=>e.status===400)
 await assert.rejects(f.auth.semantic.rebuild({force:true,retry_job_id:id},'original-request-key01'),e=>e.status===400)
 assert.equal(f.calls.length,3);assert.doesNotMatch(JSON.stringify(f.auth.snapshot()),/private-semantic-fixture|dddddddd/);assert.equal(f.auth.access_token,undefined)
 const student=fixture([],'student');await student.login();await assert.rejects(student.auth.semantic.status(),e=>e.status===403);await assert.rejects(student.auth.semantic.rebuild({force:false,retry_job_id:null},'original-request-key01'),e=>e.status===403);assert.equal(student.calls.length,2)
 const old=fixture([],'teacher',createOCRSession);await old.login();assert.equal(old.auth.semantic,undefined)
})

test('DI-SC-23 unknown rebuild result keeps original body/key available; no write replay and accepted Location is verified',async()=>{
 const f=fixture([()=>{throw new Error('transport interrupted')},receipt(),error(409,'IDEMPOTENCY_CONFLICT'),json(accepted(),202,{Location:'/api/v1/document-index?job_id=1'})]);await f.login()
 const input={force:false,retry_job_id:null},key='original-request-key01'
 await assert.rejects(f.auth.semantic.rebuild(input,key));assert.equal(f.calls.filter(c=>c.method==='POST'&&c.path.endsWith('/rebuilds')).length,1)
 assert.equal((await f.auth.semantic.rebuild(input,key)).job_id,id)
 assert.deepEqual(f.calls[2].body,f.calls[3].body);assert.equal(f.calls[2].headers['Idempotency-Key'],f.calls[3].headers['Idempotency-Key'])
 await assert.rejects(f.auth.semantic.rebuild(input,'different-request-key01'),e=>e.status===409)
 await assert.rejects(f.auth.semantic.rebuild(input,'different-request-key02'))
 assert.equal(f.calls.length,6)
})

test('DI-SC-22/24 query401 may recover identity but never automatically repeats a potentially billed search',async()=>{
 const f=fixture([error(401,'UNAUTHENTICATED'),csrf(),login('rotated-private'),csrf(),json(principal())]);await f.login()
 await assert.rejects(f.auth.semantic.search('课','vector'),e=>e.status===401)
 assert.equal(f.calls.filter(c=>c.path.startsWith('/api/v1/document-search')).length,1);assert.equal(f.auth.snapshot().phase,'authenticated')
 const state=fixture([error(401,'UNAUTHENTICATED'),csrf(),login('rotated-private'),csrf(),json(principal()),json(status())]);await state.login();await state.auth.semantic.status()
 assert.equal(state.calls.filter(c=>c.path==='/api/v1/document-index').length,2)
 const write=fixture([error(401,'UNAUTHENTICATED'),csrf(),login('rotated-private'),csrf(),json(principal())]);await write.login();await assert.rejects(write.auth.semantic.rebuild({force:false,retry_job_id:null},'original-request-key01'),e=>e.status===401)
 assert.equal(write.calls.filter(c=>c.path.endsWith('/rebuilds')).length,1)
})

test('DI-SC-24 query30 quota stays separate from write12 cooldown and remote private error text is hidden',async()=>{
 const f=fixture([error(429,'RATE_LIMITED',{'Retry-After':'5'}),receipt(),error(503,'DEPENDENCY_UNAVAILABLE')]);await f.login()
 await assert.rejects(f.auth.semantic.search('课','hybrid'),e=>e.status===429&&e.retryAt>Date.now())
 await f.auth.semantic.rebuild({force:false,retry_job_id:null},'original-request-key01')
 await assert.rejects(f.auth.semantic.search('课','vector'),e=>e.status===503&&!e.message.includes('private provider'))
 assert.equal(f.calls.length,5)
 const writing=fixture([error(429,'RATE_LIMITED',{'Retry-After':'5'})]);await writing.login();await assert.rejects(writing.auth.semantic.rebuild({force:false,retry_job_id:null},'original-request-key01'),e=>e.status===429)
 await assert.rejects(writing.auth.semantic.rebuild({force:false,retry_job_id:null},'original-request-key01'),e=>e.status===429);assert.equal(writing.calls.length,3)
})

test('DI-SC-22 stale session results, caller cancellation and invalid closure headers are rejected',async()=>{
 let release
 const f=fixture([()=>new Promise(resolve=>{release=resolve})]);await f.login();const pending=f.auth.semantic.search('课','hybrid');await new Promise(r=>setTimeout(r,0));f.auth.clear();release(json(search()));await assert.rejects(pending);assert.equal(f.auth.snapshot().phase,'anonymous')
 for(const headers of [{'Cache-Control':'public'},{'X-Request-ID':'invalid'}]){const g=fixture([json(search(),200,headers)]);await g.login();await assert.rejects(g.auth.semantic.search('课','hybrid'))}
 const wrong=fixture([error(503,'DEPENDENCY_UNAVAILABLE',{'X-Request-ID':'e'.repeat(32)})]);await wrong.login();await assert.rejects(wrong.auth.semantic.search('课','hybrid'),e=>e.status===0)
 const slow=fixture([()=>new Promise(()=>{})]);await slow.login();const c=new AbortController(),cancelled=slow.auth.semantic.search('课','hybrid',c.signal);c.abort();await assert.rejects(cancelled)
})

test('CTE hybrid read allows the backend 11-second budget without retrying',async()=>{
 const original=AbortSignal.timeout,seen=[]
 const f=fixture([(_path,init)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>resolve(json(search('hybrid',[]))),30)
  init.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(init.signal.reason)},{once:true})
 })]);await f.login()
 AbortSignal.timeout=ms=>{seen.push(ms);return original(ms===13000?100:10)}
 try{await f.auth.semantic.search('三角','hybrid');assert.deepEqual(seen,[13000]);assert.equal(f.calls.length,3)}finally{AbortSignal.timeout=original}
})
test('CTE timed-out search has a read-specific error and never automatically retries',async()=>{
 const original=AbortSignal.timeout
 const f=fixture([(_path,init)=>new Promise((_,reject)=>{init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})})]);await f.login()
 AbortSignal.timeout=()=>original(5)
 const keepAlive=setTimeout(()=>{},100)
 try{await assert.rejects(f.auth.semantic.search('三角','hybrid'),e=>/搜索响应超时/.test(e.message)&&!e.message.includes('操作结果尚未确认'));assert.equal(f.calls.length,3)}finally{AbortSignal.timeout=original;clearTimeout(keepAlive)}
})
