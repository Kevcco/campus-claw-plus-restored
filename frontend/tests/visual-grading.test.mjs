import assert from 'node:assert/strict'
import test from 'node:test'
import {createLearningClient} from '../src/learning/client.ts'
const report=()=>({model:'qwen3-vl-plus',mode:'vision',status:'suggestion',reason:'需复核',transcription:'x=12',pages:[{file_id:'a'.repeat(32),page:1,sha256:'b'.repeat(64),geometry:{original_width:2400,original_height:1600,width:1200,height:800,text_only:false}}],evidence:[{criterion_id:'1',file_id:'a'.repeat(32),page:1,quote:'x=12'}],usage:{input_tokens:100,output_tokens:20}})
const client=value=>createLearningClient(async()=>value,()=> 'teacher')
test('Visual evidence accepts persisted geometry and old page-only receipts',async()=>{
 const r=report();assert.deepEqual(await client({report:r}).visualReport('1'),r)
 delete r.pages[0].geometry;assert.deepEqual(await client({report:r}).visualReport('1'),r)
 assert.equal(await client({report:null}).visualReport('1'),null)
})
test('Visual evidence rejects foreign page and corrupt geometry',async()=>{
 for(const mutate of [r=>r.evidence[0].page=2,r=>r.pages[0].geometry.width=3000,r=>r.pages[0].geometry.original_width=0,r=>r.pages[0].geometry.text_only='true',r=>r.pages[0].extra='untrusted']){
  const r=report();mutate(r);await assert.rejects(client({report:r}).visualReport('1'))
 }
})
