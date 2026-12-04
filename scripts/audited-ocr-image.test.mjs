import assert from 'node:assert/strict'
import test from 'node:test'
import {validateAuditedOCRSelection} from './audited-ocr-image.mjs'

test('DI-SC-19 exact audited selection rejects partial scans, duplicate artifacts and incomplete native probes',()=>{
 const image={service:'document-ocr',image_id:'sha256:'+'a'.repeat(64),HIGH:0,CRITICAL:0,dockerfile_sha256:'b'.repeat(64)}
 const native={exit_code:0,uid:65532,code_files:12,native_payload_files:33,sdk_sha256:'c'.repeat(64)}
 const source={exit_code:0,summaries:[image],results:[{label:'verify exact OCR SDK code and native payload',exit_code:0,output:JSON.stringify(native)}]}
 const valid=r=>validateAuditedOCRSelection(r,'b'.repeat(64),'c'.repeat(64))
 assert.deepEqual(valid(source),image)
 for(const mutate of [r=>r.exit_code=1,r=>r.summaries=[],r=>r.summaries.push({...image}),r=>r.summaries[0].image_id='mutable:tag',r=>r.summaries[0].HIGH=1,r=>r.summaries[0].dockerfile_sha256='d'.repeat(64),r=>r.results=[],r=>r.results[0].exit_code=1]){
  const bad=structuredClone(source);mutate(bad);assert.throws(()=>valid(bad))
 }
 for(const patch of [{uid:0},{code_files:11},{native_payload_files:32},{sdk_sha256:'d'.repeat(64)}]){
  const bad=structuredClone(source);bad.results[0].output=JSON.stringify({...native,...patch});assert.throws(()=>valid(bad))
 }
})
