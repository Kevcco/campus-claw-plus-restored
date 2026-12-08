import test from 'node:test'
import assert from 'node:assert/strict'
import {practiceClient,practiceURL} from '../src/learning/practice.ts'

const source={submission_id:'9',publication_version:2,rubric_version:1,criterion_id:'1',title:'随堂测验',description:'通分'}
const student={student_id:'2',name:'甲',sources:[source]}
const scope={subject:'数学',topic:'通分',days:'7',as_of:'2026-12-06T01:00:00Z'}
const form={...scope,title:'复练',deadline:'',questions:[],students:[student],material_id:'',material_version:0}
test('复练按同一知识点与快照翻页，重复学生、无依据及未发布版本被拒',async()=>{
  const response={as_of:scope.as_of,page:2,total:21,items:[student]}
  const api=practiceClient(async(path,o)=>{
    const u=new URL(path,'http://localhost')
    assert.equal(u.pathname,'/api/v1/learning-workspace/practice/candidates')
    for(const [k,v] of Object.entries({...scope,page:'2'}))assert.equal(u.searchParams.get(k),v)
    assert.equal(o.method,'GET');assert.equal(o.body,undefined);return response
  })
  assert.equal((await api.candidates(scope,2)).items.length,1)
  for(const items of [[student,student],[{...student,sources:[]}],[{...student,sources:[{...source,publication_version:1}]}]]){
    await assert.rejects(()=>practiceClient(async()=>({...response,items})).candidates(scope,2))
  }
})
test('草稿编辑保留预期版本，生成与发布必须是独立的显式操作',async()=>{
  const calls=[],key='a'.repeat(32)
  const api=practiceClient(async(path,o)=>{
    calls.push({path,...o})
    if(path.endsWith('/publish'))return {assignment_id:'10'}
    if(path.endsWith('/generate'))return {questions:[{text:'题',criterion:'依据',max_score:1000}],material_id:'3',material_version:1,excerpt:'讲义原文',offset:0}
    return {...form,id:'6',version:2,assignment_id:''}
  })
  await api.save('6',1,form)
  assert.equal(calls.length,1);assert.equal(calls[0].method,'PUT');assert.equal(calls[0].body.expected_version,1)
  await api.generate('6',2,key);assert.deepEqual(calls[1].body,{expected_version:2,request_id:key})
  await api.publish('6',2,key);assert.deepEqual(calls[2].body,calls[1].body)
  assert.throws(()=>practiceURL(undefined,'../7'))
  const q=new URL(practiceURL({subject:'数学',topic:'a&b',days:'7'}),'http://localhost')
  assert.equal(q.searchParams.get('topic'),'a&b')
})
test('作业进度和原错题链接使用两个只读入口，进度无效时不渲染',async()=>{
  const calls=[]
  const api=practiceClient(async path=>{
    calls.push(path)
    return path.includes('/from/')?{items:[{assignment_id:'5',title:'复练'}]}:{assignment_id:'5',students:[]}
  })
  await api.assignment('5')
  assert.deepEqual(await api.from({submission:'9',publication:2,criterion:'1'}),[{assignment_id:'5',title:'复练'}])
  assert.ok(calls[1].endsWith('/from/9/2/1'))
  await assert.rejects(()=>practiceClient(async()=>({assignment_id:'5',students:[{student_id:'7',state:'pending'}]})).assignment('5'))
})
