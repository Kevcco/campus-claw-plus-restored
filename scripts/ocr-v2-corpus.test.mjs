import test from'node:test'
import assert from'node:assert/strict'
import{readFileSync}from'node:fs'
import{validateV2Corpus}from'./ocr-v2-corpus.mjs'
const root='document-parser/testdata/ocr-v2',original=JSON.parse(readFileSync(root+'/manifest.json')),lock=JSON.parse(readFileSync(root+'/corpus-lock.json')),candidate=JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/candidate.json')),read=p=>readFileSync(root+'/'+p)
test('DI-SC-16/17 fresh50 blind, original10 negatives, source100 boxes and separate25-page scanned PDFs',()=>{assert.deepEqual(validateV2Corpus(original,lock,read,candidate),{blind:50,negative:10,boxes:100,pdfs:2})})
test('DI-SC-16/17 omissions, duplicated IDs, leaked splits, altered quotes/frames and file bytes fail closed',()=>{
 for(const change of [m=>m.pages.pop(),m=>m.pages[1].id=m.pages[0].id,m=>m.pages[0].split='development-positive',m=>m.pages[0].boxes[0].char_end++,m=>m.pages[0].boxes[0].bbox=[.8,.2,.1,.3],m=>m.pages[0].width++,m=>m.pages[0].pdf_page=26,m=>m.pdfs[0].pages=24]){const m=structuredClone(original);change(m);assert.throws(()=>validateV2Corpus(m,lock,read,candidate))}
 assert.throws(()=>validateV2Corpus(original,lock,p=>p===original.pages[0].file?Buffer.from('changed'):read(p),candidate))
 const extra={...lock,'.env':'0'.repeat(64)};assert.throws(()=>validateV2Corpus(original,extra,read,candidate))
})
