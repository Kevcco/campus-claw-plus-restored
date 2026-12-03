import test from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {importSkillPreview} from '../src/learning/skill-import.ts'
import {previewReview,publishPreview} from '../src/learning/batchReview.ts'

test('SP-02 nested skill resources are isolated and unsupported scripts explicitly listed',async()=>{
 const file=new File([zipSync({'A/SKILL.md':strToU8('# A\n说明'),'A/notes.md':strToU8('资料甲'),'A/B/SKILL.md':strToU8('# B\n说明'),'A/B/notes.txt':strToU8('资料乙'),'A/run.py':strToU8('never execute')})],'skills.zip')
 const p=await importSkillPreview(file)
 assert.deepEqual(p.skipped,['A/run.py'])
 assert.deepEqual(p.skills.map(i=>i.package.resources),[[{path:'notes.md',text:'资料甲'}],[{path:'notes.txt',text:'资料乙'}]])
 for(const path of ['a/../SKILL.md','/SKILL.md','a/nested.zip'])await assert.rejects(importSkillPreview(new File([zipSync({'SKILL.md':strToU8('# A\n说明'),[path]:strToU8('bad')})],'bad.zip')))
})
const grade=()=>({version:1,criteria:[{criterion_id:'1',description:'过程',max_score:10000}],suggestion:{items:[{criterion_id:'1',score:5500,max_score:10000,reason:'补充步骤'}],total_score:5500,max_total:10000}})
test('GW-02 batch preview publishes exact reviewed snapshot; conflicts stop before writing',async()=>{
 const g=grade(),row=previewReview('1',g);assert.equal(row.score,5500)
 const calls=[];const client={grade:async()=>structuredClone(g),saveReview:async(id,version,items,reason)=>{calls.push({id,version,items,reason});return {version:2}},publish:async(id,version)=>{calls.push({id,version});return {}}}
 await publishPreview(client,row,new AbortController().signal)
 assert.equal(calls.length,2);assert.deepEqual(calls[1],{id:'1',version:2})
 calls.length=0;g.version=2;await assert.rejects(publishPreview(client,row,new AbortController().signal),/版本/).catch(()=>{throw Error('preview must hold immutable snapshot')})
})
test('GW-02 uncertain publish is never retried and cancelled work never sends',async()=>{
 const g=grade(),row=previewReview('2',g);let writes=0,publishes=0
 const client={grade:async()=>g,saveReview:async()=>{writes++;return {version:2}},publish:async()=>{publishes++;throw Error('connection lost')}}
 await assert.rejects(publishPreview(client,row,new AbortController().signal));assert.equal(writes,1);assert.equal(publishes,1)
 const c=new AbortController();c.abort();await assert.rejects(publishPreview(client,row,c.signal));assert.equal(writes,1)
 const no=grade();delete no.suggestion;assert.equal(previewReview('3',no),undefined)
})

test('SP-02 structured JSON resets imported ownership and validates resource/tool dependencies',async()=>{
 const parse=value=>importSkillPreview(new File([JSON.stringify(value)],'skill.json'))
 const value={name:'资料卡片',instructions:'按资料生成卡片',package:{id:'a'.repeat(32),version:99,equipped_version:99,description:'总结资料',required_tools:['convert_length'],resources:[{path:'references/notes.md',text:'1 米 = 100 厘米'}]}}
 const p=await parse(value);assert.equal(p.skills[0].package.id,'');assert.equal(p.skills[0].package.version,0);assert.deepEqual(p.skills[0].package.required_tools,['convert_length']);assert.equal(p.skills[0].enabled,false)
 value.package.resources[0].path='../secret.txt';await assert.rejects(parse(value))
 value.package.resources=[];value.package.required_tools=['tool;run'];await assert.rejects(parse(value))
})
