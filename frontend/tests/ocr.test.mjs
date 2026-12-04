import test from 'node:test'
import assert from 'node:assert/strict'
import { createOCRClient } from '../src/ocr/client.ts'
import { parseStatus, parseSource, parseRevision, parseSearch, validateReview, checkCitation } from '../src/ocr/contracts.ts'
import { loadOCRPublic } from '../../scripts/ocr-public-contract.mjs'

const id='9223372036854775807'
const status={document_id:id,title:'课堂扫描',format:'pdf',original_version:1,original_status:'needs_ocr',page_count:1,status:'ready',latest_revision:2,published_revision:2,attempts:1,failure_reason:null,can_start:false,can_retry:false}
const revision={document_id:id,original_version:1,revision:2,kind:'review',body:'课程😀\n\n第二页',pages:[{page:1,text:'课程😀'},{page:2,text:'第二页'}]}
const source={status:'needs_review',engine:'tesseract-5.5.4-fast-8741641',body:'课程😀',quality:'low_quality',pages:[{page:1,width:1000,height:500,rotation_applied:0,source:'ocr',char_start:0,char_end:3,words:[{text:'课程😀',char_start:0,char_end:3,bbox:[.1,.2,.4,.5],engine_confidence:45}]}]}
const review={base_revision:1,acknowledged:true,pages:[{page:1,text:'  教师😀\n\t'}]}
const citation={document_id:id,title:'课堂扫描',revision:2,page:2,char_start:5,char_end:8,quote:'第二页',url:`/api/v1/documents/${id}/ocr-revisions/2`}
test('DI-SC-05/18 frontend agrees with both frozen schema paths and preserves 200-page original status',async()=>{
 const {direct,via}=await loadOCRPublic()
 for(const [name,value,parse] of [['Status',status,v=>parseStatus(v,id)],['Revision',revision,v=>parseRevision(v,id,2)],['Search',{mode:'keyword',items:[citation]},parseSearch]]){
  for(const v of [value,{...value,extra:'private'}]){const valid=!Object.hasOwn(v,'extra');assert.equal(direct[name](v),valid);assert.equal(via[name](v),valid);if(valid)assert.deepEqual(parse(v),v);else assert.throws(()=>parse(v))}
 }
 const original={...status,original_status:'ready',status:'not_required',page_count:200,latest_revision:null,published_revision:null,attempts:0}
 assert.deepEqual(parseStatus(original,id),original);assert.throws(()=>parseStatus({...original,page_count:201},id))
 assert.throws(()=>parseStatus({...status,document_id:'1'},id));assert.throws(()=>parseStatus({...status,latest_revision:1},id))
 assert.throws(()=>parseStatus({...status,status:'failed',published_revision:null,failure_reason:'language_missing',can_retry:true},id))
})
test('DI-SC-17/18 source words use Unicode offsets and immutable original raster boxes',()=>{
 assert.deepEqual(parseSource(source),source)
 assert.deepEqual(parseSource({...source,engine:'tesseract-5.5.4-fast-8741641-osd6-script'}),{...source,engine:'tesseract-5.5.4-fast-8741641-osd6-script'})
 assert.throws(()=>parseSource({...source,engine:'tesseract-5.5.4-fast-8741641-osd6-script-unknown'}))
 const layer=structuredClone(source);layer.engine='tesseract-5.5.4-fast-8741641-osd6-script';layer.pages[0].source='text_layer';layer.pages[0].words=[]
 assert.deepEqual(parseSource(layer),layer)
 for(const change of [s=>s.engine='tesseract-5.5.4-fast-8741641',s=>s.pages[0].rotation_applied=90,s=>s.pages[0].words=source.pages[0].words]){const bad=structuredClone(layer);change(bad);assert.throws(()=>parseSource(bad))}
 for(const change of [s=>s.pages[0].words[0].char_end=4,s=>s.pages[0].words[0].bbox=[.4,.2,.1,.5],s=>s.pages[0].words[0].engine_confidence=NaN,s=>s.pages[0].width=20000000,s=>s.pages[0].words[0].text='课程',s=>s.pages[0].char_start=1,s=>s.body='\ud800']){const v=structuredClone(source);change(v);assert.throws(()=>parseSource(v))}
})
test('DI-SC-18 reviewed page membership and historical citations are checked against fixed revisions',()=>{
 checkCitation(revision,citation)
 checkCitation(revision,citation,status.title)
 assert.throws(()=>checkCitation(revision,{...citation,title:"错误标题"},status.title))
 for(const c of [{...citation,page:1},{...citation,char_start:4},{...citation,revision:3}])assert.throws(()=>checkCitation(revision,c))
 assert.throws(()=>parseRevision({...revision,kind:'ocr'},id,2))
 assert.throws(()=>parseRevision({...revision,pages:[{page:1,text:'课程😀'},{page:3,text:'第二页'}]},id,2))
 assert.throws(()=>parseRevision({...revision,body:'changed'},id,2))
 assert.throws(()=>parseSearch({mode:'keyword',items:[citation,citation]}))
 assert.throws(()=>parseSearch({mode:'keyword',items:[{...citation,url:`/api/v1/documents/${id}`}]}))
})
test('DI-SC-18 review validates full byte limits, preserves whitespace and snapshots caller mutation',()=>{
 const snapshot=validateReview(review);assert.deepEqual(snapshot,review);review.pages[0].text+='changed';assert.notEqual(snapshot.pages[0].text,review.pages[0].text)
 validateReview({base_revision:1,acknowledged:true,pages:[{page:1,text:'<'.repeat(2097152)}]})
 for(const body of [{...review,acknowledged:false},{...review,base_revision:2147483647},{...review,pages:[{page:2,text:'x'}]},{...review,pages:[{page:1,text:'😀'.repeat(524289)}]},{...review,pages:[{page:1,text:'\r'}]},{...review,pages:Array.from({length:101},(_,i)=>({page:i+1,text:'x'}))}])assert.throws(()=>validateReview(body))
})
test('DI-SC-18/19 seven operations keep exact paths, empty POST bodies, accepted revisions and Unicode query',async()=>{
 const calls=[],q='𠮷'.repeat(2000),responses=[status,source,revision,{document_id:id,revision:2,status:'ready'},{document_id:id,status:'accepted'},{document_id:id,status:'accepted'},{mode:'keyword',items:[citation]}]
 const c=createOCRClient(async(path,options)=>{calls.push({path,...options});return responses.shift()},()=> 'teacher')
 await c.status(id);await c.source(id);await c.revision(id,2);await c.review(id,{base_revision:1,acknowledged:true,pages:[{page:1,text:'校对'}]},'A_test-key-123456');await c.action(id,'start');await c.action(id,'retry');await c.search(q)
 assert.deepEqual(calls.map(c=>c.path),[`/api/v1/documents/${id}/ocr`,`/api/v1/documents/${id}/ocr-source`,`/api/v1/documents/${id}/ocr-revisions/2`,`/api/v1/documents/${id}/ocr-reviews`,`/api/v1/documents/${id}/ocr-jobs`,`/api/v1/documents/${id}/ocr-retry`,`/api/v1/ocr-search?q=${encodeURIComponent(q)}&mode=keyword&top_k=10`])
 assert.deepEqual(calls.map(c=>[c.method,c.success]),[['GET',200],['GET',200],['GET',200],['POST',201],['POST',202],['POST',202],['GET',200]])
 assert.equal(calls[2].maximum,26*1048576);for(const call of calls.slice(4,6)){assert.equal(call.body,undefined);assert.equal(call.key,undefined)}
})
test('DI-SC-18 private source and writes stop before transport for students; no automatic replay of lost receipts',async()=>{
 let calls=0;const c=createOCRClient(async()=>{calls++;throw new Error('lost receipt')},()=> 'student')
 await assert.rejects(c.source(id));await assert.rejects(c.revision(id,1));await assert.rejects(c.review(id,review,'a'.repeat(32)));await assert.rejects(c.action(id,'start'));assert.equal(calls,0)
 const teacher=createOCRClient(async()=>{calls++;throw new Error('lost receipt')},()=> 'teacher')
 await assert.rejects(teacher.review(id,review,'a'.repeat(32)));assert.equal(calls,1)
 for(const run of [()=>teacher.status('01'),()=>teacher.revision(id,0),()=>teacher.search(' '),()=>teacher.search('𠮷'.repeat(2001)),()=>teacher.action(id,'delete'),()=>teacher.review(id,review,'short')])await assert.rejects(run)
 assert.equal(calls,1)
})


test('DI-SC-18 OCR routes bind canonical IDs and persisted revision paths', async () => {
 const {ocrRoute,ocrPath}=await import('../src/ocr/contracts.ts')
 assert.deepEqual(ocrRoute(ocrPath('9223372036854775807',2147483647)),{id:'9223372036854775807',revision:2147483647})
 assert.deepEqual(ocrRoute(ocrPath('1')),{id:'1',revision:undefined})
 for(const path of ['/app/materials/documents/01/ocr','/app/materials/documents/0/ocr','/app/materials/documents/9223372036854775808/ocr','/app/materials/documents/1/ocr/revisions/0','/app/materials/documents/1/ocr/revisions/02','/app/materials/documents/1/ocr/revisions/2147483648','/app/materials/documents/1/ocr/extra']) assert.equal(ocrRoute(path),undefined)
 for(const n of [0,-1,2147483648,NaN])assert.throws(()=>ocrPath('1',n))
})
