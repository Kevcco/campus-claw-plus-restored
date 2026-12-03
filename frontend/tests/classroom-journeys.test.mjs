import test from 'node:test'
import assert from 'node:assert/strict'
import {parseClassroomContext,parseJourneyPage,journeysClient} from '../src/learning/journeys.ts'
const filters={assignment_id:'',state:'all',from:'',to:'',page:1,page_size:20}
const record={submission_id:'1',assignment_id:'1',title:'换算',assignment_version:1,rubric_version:1,publication_version:2,submitted_at:'2026-11-30T00:00:00.123000Z',published_at:null,score:3000,max_score:10000,criterion_id:'1',description:'过程',state:'pending',correction_version:0}
const page=()=>({version:1,class_id:'1',as_of:'2026-11-30T01:00:00Z',filters:{...filters},total:1,items:[{...record}]})
test('CJ-01 trusted context requires current class and refuses duplicate or invalid identities',()=>{
 const c={version:1,display_name:null,current_class:{id:'1',name:'一班'},classes:[{id:'1',name:'一班'}]};assert.deepEqual(parseClassroomContext(c),c)
 for(const bad of [{...c,classes:[]},{...c,classes:[...c.classes,...c.classes]},{...c,role:'teacher'},{...c,current_class:{id:'9223372036854775808',name:'一班'}}])assert.throws(()=>parseClassroomContext(bad))
})
test('LR-01 rejects incomplete, contradictory and unsafe grade responses instead of showing zero',()=>{
 assert.deepEqual(parseJourneyPage(page()),page())
 for(const change of [p=>p.items=[],p=>p.items[0].score=-1,p=>p.items[0].score=10000,p=>p.items[0].state='saved',p=>p.items[0].publication_version=1,p=>p.items[0].student_id='2',p=>p.filters.page_size=51,p=>p.items[0].submission_id='9223372036854775808']){const p=page();change(p);assert.throws(()=>parseJourneyPage(p))}
 const p=page();p.total=2;p.items.push({...record});assert.throws(()=>parseJourneyPage(p))
 const saved=page();saved.items[0].state='saved';saved.items[0].correction_version=2;assert.equal(parseJourneyPage(saved).items[0].state,'saved')
})
test('LR-02 progress preserves absolute scores and missing publication dates; list reads never use POST',async()=>{
 const p=page();for(const k of ['criterion_id','description','state','correction_version'])delete p.items[0][k];p.items[0].attempt=2
 assert.equal(parseJourneyPage(p,true).items[0].score,3000)
 const calls=[];const api=journeysClient(async(path,options)=>{calls.push({path,options});return p});await api.progress(new URLSearchParams('page=1'))
 assert.equal(calls[0].options.method,'GET');assert.equal(calls[0].options.body,undefined)
 p.items[0].max_score=0;assert.throws(()=>parseJourneyPage(p,true))
})

test('CJ-02 all 128 database characters remain valid for trusted class names',()=>{const c={version:1,display_name:null,current_class:{id:'1',name:'x'.repeat(128)},classes:[{id:'1',name:'x'.repeat(128)}]};assert.equal(parseClassroomContext(c).current_class.name.length,128);c.current_class.name+='x';assert.throws(()=>parseClassroomContext(c))})
