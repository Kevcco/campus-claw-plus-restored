import assert from 'node:assert/strict'
import {imageSize,sha256,thresholds} from './ocr-corpus.mjs'
export function validateV2Corpus(manifest,lock,load,candidate){
 assert.equal(manifest.version,2);assert.equal(manifest.pages.length,60)
 assert.equal(manifest.authoring.font_sha256,candidate.holdout_authoring.font_sha256)
 assert.deepEqual(thresholds,{clear_micro_cer:.05,rotated_micro_cer:.10,bbox_iou:.5,bbox_match_rate:.95,page_accuracy:1,negative_review_minimum:9})
 const seen=new Set(),images=new Set(),texts=new Set(),boxes=new Set(),groups={},rotations={},languages={}
 for(const p of manifest.pages){
  assert.match(p.file,/^(blind\/v2-(zh|en)-[0-9]{2}|development-negative\/negative-[0-9]{2})\.(png|jpe?g)$/)
  assert.ok(!seen.has(p.id));seen.add(p.id);const raw=load(p.file);assert.equal(raw.length,p.bytes);assert.equal(sha256(raw),p.sha256);assert.ok(!images.has(p.sha256));images.add(p.sha256)
  assert.deepEqual(imageSize(raw),[p.width,p.height]);assert.ok(p.width*p.height<=20000000)
  groups[p.group]=(groups[p.group]??0)+1
  if(p.split==='development-negative'){assert.equal(p.group,'negative');assert.equal(p.gold,null);assert.deepEqual(p.boxes,[]);continue}
  assert.equal(p.split,'blind');assert.match(p.id,/^v2-(zh|en)-[0-9]{2}$/);assert.ok(['zh','en'].includes(p.language));assert.ok(['clear_zh','clear_en','rotated'].includes(p.group))
  if(p.group!=='rotated'){assert.equal(p.group,'clear_'+p.language);assert.equal(p.clockwise_rotation,0)}else{assert.ok([90,180,270].includes(p.clockwise_rotation));rotations[p.clockwise_rotation]=(rotations[p.clockwise_rotation]??0)+1;languages[p.language]=(languages[p.language]??0)+1}
  assert.deepEqual([p.width,p.height],[90,270].includes(p.clockwise_rotation)?[2339,1654]:[1654,2339]);assert.equal(p.dpi,200);assert.ok([400,500,600].includes(p.font_weight))
  assert.equal(typeof p.gold,'string');assert.ok(p.gold.length>0);assert.equal(p.gold.normalize('NFC'),p.gold);assert.ok(!texts.has(p.gold));texts.add(p.gold)
  assert.equal(p.boxes.length,2);const chars=[...p.gold]
  for(const b of p.boxes){assert.ok(!boxes.has(b.id));boxes.add(b.id);assert.ok(Number.isInteger(b.char_start)&&Number.isInteger(b.char_end)&&b.char_start>=0&&b.char_end>b.char_start&&b.char_end<=chars.length);assert.equal(chars.slice(b.char_start,b.char_end).join(''),b.text);assert.equal(b.bbox.length,4);assert.ok(b.bbox.every(n=>Number.isFinite(n)&&n>=0&&n<=1));assert.ok(b.bbox[0]<b.bbox[2]&&b.bbox[1]<b.bbox[3])}
 }
 assert.deepEqual(groups,{clear_zh:20,rotated:10,clear_en:20,negative:10});assert.deepEqual(rotations,{'90':4,'180':3,'270':3});assert.deepEqual(languages,{zh:5,en:5});assert.equal(boxes.size,100)
 assert.equal(manifest.pdfs.length,2)
 const mappings=new Set()
 for(const pdf of manifest.pdfs){assert.match(pdf.file,/^pdf\/blind-0[12]\.pdf$/);assert.equal(pdf.pages,25);assert.equal(pdf.scanned_only,true);const raw=load(pdf.file);assert.equal(raw.length,pdf.bytes);assert.ok(raw.length<=10485760);assert.equal(sha256(raw),pdf.sha256);assert.equal(raw.toString('ascii',0,5),'%PDF-');for(const p of manifest.pages.filter(p=>p.pdf_file===pdf.file)){assert.ok(Number.isInteger(p.pdf_page)&&p.pdf_page>=1&&p.pdf_page<=25);const key=pdf.file+'/'+p.pdf_page;assert.ok(!mappings.has(key));mappings.add(key)}}
 assert.equal(mappings.size,50)
 const paths=['manifest.json','licenses/NotoSansSC-OFL.txt',...manifest.pages.map(p=>p.file),...manifest.pdfs.map(p=>p.file)].sort()
 assert.deepEqual(Object.keys(lock).sort(),paths)
 for(const name of paths){assert.ok(!name.split('/').includes('..'));assert.equal(sha256(load(name)),lock[name],'Frozen v2 input drift: '+name)}
 return{blind:50,negative:10,boxes:100,pdfs:2}
}
