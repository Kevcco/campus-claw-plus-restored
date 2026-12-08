import test from 'node:test'
import assert from 'node:assert/strict'
import { insightParams, queryFromURL, parseInsights, readHelpSource, buildHelpQuestion, helpURL, insightsClient, loadHelpDraft } from '../src/learning/insights.ts'

const totals = {mistakes:0, corrected:0, passed:0, needs_practice:0, uncertain:0, unreviewed:0}
const sample = {days:'7',as_of:'2026-12-04T00:00:00.000000Z',page:1,total:0,totals,subjects:[],topics:[],items:[]}
test('Insight queries preserve uncategorized filters and full-score drilldown', async()=>{
  const filters=queryFromURL(new URLSearchParams('subject=&topic=&detail=all&class_id=2'), 'insights')
  assert.equal(filters.days,'7')
  assert.equal(queryFromURL(new URLSearchParams(),'notebook').days,'all')
  const params=insightParams(filters)
  assert(params.has('subject')&&params.has('topic'))
  assert.equal(params.has('state'),false)
  assert.equal(params.get('detail'),'all')
  assert.equal(params.has('class_id'),false)
  const read=insightsClient(async path=>{assert.equal(path,'/api/v1/learning-workspace/insights?'+params);return sample})
  assert.equal((await read(filters,new AbortController().signal)).total,0)
  assert.throws(()=>parseInsights({...sample,days:'30'},filters))
  assert.throws(()=>parseInsights({...sample,totals:{...totals,corrected:-1}},filters))
})
test('Draft lookup verifies the current published deduction before fetching historical correction text',async()=>{
  const source={submission:'4',publication:3,criterion:'6'}, signal=new AbortController().signal
  let version=3,score=150,reads=0
  const assignments={
    submission:async id=>{assert.equal(id,'4');return {id,assignment_id:'8',assignment_version:1}},
    detail:async id=>{assert.equal(id,'8');return {id,version:1,description:'请计算两个分数的和。'}}
  }
  const client={
    grade:async()=>({published:{review:{version,items:[{criterion_id:'6',score,max_score:200}]}}}),
    correction:async()=>{reads++;return {item:{description:'通分'},original_answer:'初稿\r\n分数',feedback:'提示\u0000'}}
  }
  const draft=await loadHelpDraft(client,assignments,source,signal)
  assert(draft.includes('原题：请计算两个分数的和。')&&draft.includes('初稿\n分数')&&!draft.includes('\u0000'))
  version++
  await assert.rejects(loadHelpDraft(client,assignments,source,signal))
  version--;score=200
  await assert.rejects(loadHelpDraft(client,assignments,source,signal))
  client.grade=async()=>({published:null})
  await assert.rejects(loadHelpDraft(client,assignments,source,signal))
  assert.equal(reads,1)
  client.grade=async()=>({published:{review:{version:3,items:[{criterion_id:'6',score:1,max_score:2}]}}})
  assignments.detail=async id=>({id,version:2,description:'changed question'})
  await assert.rejects(loadHelpDraft(client,assignments,source,signal),/版本/)
})
test('Mistake help link contains only source coordinates and seeds a bounded editable draft',()=>{
  const source={submission:'4',publication:3,criterion:'6'}
  const url=new URL(helpURL(source),'https://local.test')
  assert.equal(url.pathname,'/app/assistant')
  assert.deepEqual(readHelpSource(url.searchParams),source)
  assert.equal(readHelpSource(new URLSearchParams('from=mistake&publication=1&submission=4&criterion=6')),undefined)
  const draft=buildHelpQuestion('原作业'+ '🌻'.repeat(4000),{item:{description:'通分'},original_answer:'🌻'.repeat(4000),feedback:'核对分子'})
  assert(draft.includes('通分')&&draft.includes('核对分子')&&draft.includes('原作业')&&draft.length<2000&&draft.isWellFormed())
  assert(!url.search.includes('分子'))
})
