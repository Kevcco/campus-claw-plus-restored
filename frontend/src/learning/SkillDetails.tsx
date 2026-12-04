import { useEffect, useRef, useState } from 'react'
import type { Preference } from './workspace'
import { newSkillPackage } from './workspace'
import type { LearningClient } from './client'
import { Answer } from './Answer'

export function toolDescription(item:Preference){return item.value.includes('#convert_length')?'换算厘米、米等长度单位，检查单位是否一致。':item.value==='check-arithmetic-step'?'核对一步整数算式。不支持小数、分数和多步表达式。':'连接课堂服务，让助手使用这项工具。'}
export function toolExample(item:Preference){return item.value.includes('#convert_length')?'把 376 厘米换算成米。':item.value==='check-arithmetic-step'?'请检查 12 × 3 = 36 是否正确。':'根据这项工具提供的用途填写问题。'}
export function skillExample(item:Preference){
 if(item.package?.example)return item.package.example
 if(/错题|归因/.test(item.name))return '我把 376 厘米换算成了 37.6 米，请帮我找出原因，再出一道类似的题。'
 if(/摘要|卡片/.test(item.name))return '请把这段资料整理成三个要点和五张复习卡片。'
 if(/出题|评分/.test(item.name))return '请围绕长度换算出三道题，附答案和分项评分标准。'
 return '请用生活中的例子解释为什么 1 米等于 100 厘米，先让我想一想。'
}
export function skillDescription(item:Preference){return item.package?.description||item.value.split(/[。\n]/)[0].slice(0,100)||'自定义讲解方法'}
export function SkillDetailsEditor({item,change}:{item:Preference;change:(item:Preference)=>void}){
 const pack=item.package??newSkillPackage()
 const edit=(field:'description'|'example'|'output',value:string)=>change({...item,package:{...pack,[field]:value}})
 return <>
 <label>适合做什么<input maxLength={320} value={pack.description} placeholder="例如：找出错题原因，并出一道巩固练习" onChange={e=>edit('description',e.target.value)}/></label>
 <label>试用例题<textarea rows={2} maxLength={1000} value={pack.example} placeholder={skillExample(item)} onChange={e=>edit('example',e.target.value)}/></label>
 <label>希望助手怎么做<textarea rows={5} required maxLength={12000} value={item.value} onChange={e=>change({...item,value:e.target.value})}/></label>
 <details><summary>输出要求与参考资料</summary>
 <label>所需工具名称<input value={(pack.required_tools??[]).join(', ')} placeholder="可选，例如 convert_length" onChange={e=>change({...item,package:{...pack,required_tools:e.target.value.split(/[,，\s]+/).filter(Boolean)}})}/><small>仅声明依赖；仍需在助手设置中明确配备。默认讲解技能无需额外工具。</small></label>
 <label>输出要求<textarea rows={2} maxLength={1000} value={pack.output} placeholder="例如：错因、正确步骤、一道变式题" onChange={e=>edit('output',e.target.value)}/></label>
 {pack.resources.length?pack.resources.map(r=><details key={r.path}><summary>{r.path}</summary><pre>{r.text}</pre></details>):<p>可通过 ZIP 导入 SKILL.md 和文本参考资料。</p>}
 </details>
 {pack.version>0&&<p className="muted">当前第 {pack.version} 版。修改会保存新版本；已装备版本保持，升级由你决定。</p>}
 </>
}
export function SkillTrialPanel({client,item}:{client:LearningClient;item:Preference}){
 const [question,setQuestion]=useState(skillExample(item)),[result,setResult]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const [pending,setPending]=useState<{id:string;question:string}>(),[terminal,setTerminal]=useState(false)
 const life=useRef(new AbortController()),lock=useRef(false)
 useEffect(()=>{const c=new AbortController();life.current=c;return()=>c.abort()},[])
 async function run(){if(lock.current||!question.trim())return;lock.current=true;setBusy(true);setNotice('')
  const attempt=pending??{id:crypto.randomUUID(),question};setPending(attempt)
  try{const v=await client.workspace.trial(item,attempt.question,attempt.id,life.current.signal);if(!life.current.signal.aborted){setResult(v.answer);setTerminal(v.state!=='running');setNotice(v.state==='completed'?'试用完成，未写入聊天或助手记忆。':v.state==='running'?'仍在处理中，稍后可查回结果。':'本次试用未完成。原请求不会再次发送；你可以明确开始一次新试用。')}}
  catch{if(!life.current.signal.aborted)setNotice('结果尚未确认。点击查回结果不会重复调用模型。')}
  finally{lock.current=false;if(!life.current.signal.aborted)setBusy(false)}
 }
 return <section className="skill-trial"><p>正在试用 <strong>{item.name}</strong> 第 {item.package?.version} 版。真实模型调用计入现有预算；不会修改助手装备或助手记忆。本次只试用讲解；需要工具执行时，请在助手对话中使用。</p>
 <label>试用问题<textarea rows={3} maxLength={2000} value={question} disabled={busy||!!pending} onChange={e=>setQuestion(e.target.value)}/></label>
 <div className="auth-actions"><button type="button" className="primary" disabled={busy||terminal||!question.trim()} onClick={()=>void run()}>{busy?'正在试用…':pending?'查回本次结果':'开始试用'}</button>
 {terminal&&<button type="button" onClick={()=>{setPending(undefined);setTerminal(false);setResult('');setNotice('')}}>新一次试用</button>}</div>
 {notice&&<p role="status">{notice}</p>}{result&&<Answer text={result}/>}</section>
}
