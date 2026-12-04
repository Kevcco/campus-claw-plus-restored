import test from 'node:test'
import assert from 'node:assert/strict'
import {parseEvidence,citedLabels} from '../src/learning/evidence.ts'
const hash='a'.repeat(64)
const citation={material_id:'1',chunk_id:'2',material_version:1,title:'课堂资料',ordinal:0,char_start:0,char_end:2,quote:'原文',url:'/api/v1/materials/1'}
const source={label:'资料1',kind:'class_material',name:'课堂资料',text:'原文',version:'1',citation,unavailable:false}
const record=()=>({sources:[structuredClone(source)],source_sha256:hash,answer_sha256:hash,correction:null})
test('EL-01 exact source identity and legacy lack of evidence remain distinct',()=>{
 assert.equal(parseEvidence(null),null);assert.deepEqual(parseEvidence(record()),record())
 const general=record();general.sources=[];assert.equal(parseEvidence(general).sources.length,0)
})
test('EL-01 fabricated quote, version, URI and source numbers are rejected',()=>{
 for(const mutate of [v=>v.sources[0].text='伪造',v=>v.sources[0].version='2',v=>v.sources[0].citation.url='https://untrusted.invalid',v=>v.sources[0].label='资料2',v=>v.sources[0].citation.char_end=8]){
  const v=record();mutate(v);assert.throws(()=>parseEvidence(v))
 }
})
test('EL-01 withdrawn source must not carry original text or a clickable citation',()=>{
 const v=record();v.sources[0]={...source,name:'资料已不可访问',text:'',version:'',citation:null,unavailable:true};assert.ok(parseEvidence(v).sources[0].unavailable)
 v.sources[0].text='泄露原文';assert.throws(()=>parseEvidence(v))
})
test('EL-02 correction remains pending and bound to an answer version',()=>{
 const v=record();v.correction={answer_sha256:hash,reason:'原文未支持结论',correction:'需要补充条件',version:1,state:'pending'};assert.equal(parseEvidence(v).correction.version,1)
 for(const mutate of [v=>v.correction.version=0,v=>v.correction.state='approved',v=>v.correction.answer_sha256='wrong']){const x=structuredClone(v);mutate(x);assert.throws(()=>parseEvidence(x))}
})
test('EL-01 personal attachments require immutable content version and no public URL',()=>{
 const v=record();v.sources[0]={label:'资料1',kind:'personal_file',name:'笔记.pdf',text:'私有片段',version:hash,citation:null,unavailable:false};assert.equal(parseEvidence(v).sources[0].kind,'personal_file')
 v.sources[0].citation=citation;assert.throws(()=>parseEvidence(v))
})

test('Explicit class text and personal notes require their own source identity while visible', () => {
  for (const kind of ['selected_text', 'personal_note']) {
    const value = record()
    const selected = { ...source, kind, source_id: '2', version: hash, citation: null }
    value.sources = [selected]
    assert.equal(parseEvidence(value).sources[0].source_id, '2')
    value.sources = [{ ...selected, source_id: undefined }]
    assert.throws(() => parseEvidence(value))
    value.sources = [{ ...selected, unavailable: true, text: '', version: '' }]
    assert.throws(() => parseEvidence(value))
    delete value.sources[0].source_id
    assert.ok(parseEvidence(value).sources[0].unavailable)
  }
})

test('EL-01 numbered references exclude code and do not invent support',()=>{
 assert.deepEqual([...citedLabels('根据[资料1]与[资料3]，但代码`[资料2]`不算引用。')],['资料1','资料3'])
 assert.deepEqual([...citedLabels('```\n[资料4]\n```')],[])
})

test('EL-01 real-provider source title references keep both conflicting sources visible',()=>{
 assert.deepEqual([...citedLabels('资料1《活动通知》说12月9日，资料2《班级日历》说12月11日。')],['资料1','资料2'])
 assert.deepEqual([...citedLabels('资料100份，版本资料1a；`资料3《代码》`不算引用。')],[])
})
