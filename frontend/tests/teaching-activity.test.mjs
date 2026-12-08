import test from 'node:test'
import './insights-cases.mjs'
import './practice-cases.mjs'
import './assignment-labels-cases.mjs'
import assert from 'node:assert/strict'
import {parseTeachingActivity} from '../src/learning/teaching-activity.ts'
import {journeysClient} from '../src/learning/journeys.ts'
const good=()=>({version:1,class_id:'1',as_of:'2026-12-02T12:00:00Z',from:'2026-11-25T12:00:00Z',filters:{days:7,kind:'all',state:'all',page:1,page_size:20},counts:{assignments:0,submissions:0,publications:0,attempts:3,succeeded:1,failed:0,unknown:1,running:1,ended:2,input_tokens:10,output_tokens:5,missing_usage:2},undated_reviews:2,undated_publications:1,total:1,items:[{kind:'grading',object_id:'3',title:'数学',at:'2026-12-01T12:00:00Z',state:'unknown',input_tokens:null,output_tokens:null,duration_ms:null}]})
test('TA-01 unknown is an ended nonsuccess; missing usage remains distinct from zero',()=>{
 assert.equal(parseTeachingActivity(good()).items[0].input_tokens,null)
 for(const c of [{ended:1},{attempts:2},{missing_usage:4},{input_tokens:-1}])assert.throws(()=>parseTeachingActivity({...good(),counts:{...good().counts,...c}}))
 for(const p of [{days:8},{page:0},{page_size:51},{kind:'chat'}])assert.throws(()=>parseTeachingActivity({...good(),filters:{...good().filters,...p}}))
 assert.throws(()=>parseTeachingActivity({...good(),ledger_balance:123}))
 assert.throws(()=>parseTeachingActivity({...good(),items:[{...good().items[0],at:'2026-11-24T12:00:00Z'}]}))
})
test('TA-02 navigation is a bounded readonly request and malformed data fails',async()=>{
 const calls=[];const c=journeysClient(async(...args)=>{calls.push(args);return good()})
 await c.activity(new URLSearchParams({days:'7'}));assert.equal(calls[0][0],'/api/v1/classroom/activity?days=7');assert.equal(calls[0][1].method,'GET');assert.equal(calls[0][1].body,undefined)
 await assert.rejects(()=>journeysClient(async()=>({})).activity(new URLSearchParams()))
})
