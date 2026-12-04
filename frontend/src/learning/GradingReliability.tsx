import {useEffect,useState} from 'react'
import type {LearningClient,Criterion} from './client'
import type {GradingReliability} from './reliability'
const points=(n:number)=>(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2})
export function GradingReliabilityPanel({client,submission,publication,criteria}:{client:LearningClient;submission:string;publication:number;criteria:Criterion[]}){
 const [data,setData]=useState<GradingReliability>(),[error,setError]=useState(''),[revision,reload]=useState(0)
 useEffect(()=>{const c=new AbortController();setData(undefined);setError('');void client.gradingReliability(submission,c.signal).then(v=>{if(!c.signal.aborted){if(v.submission_id!==submission)throw new Error();setData(v)}}).catch(()=>{if(!c.signal.aborted)setError('复核提示读取失败。请先查看原件与评分依据。')});return()=>c.abort()},[client,submission,publication,revision])
 if(error)return <p role="alert">{error} <button type="button" onClick={()=>reload(n=>n+1)}>重新读取</button></p>
 if(!data||!data.ai_available&&!data.warnings.length)return null
 return <section className="learning-note" aria-label="批改复核提示"><h3>采用建议前核对</h3>
  {data.warnings.length?<ul>{data.warnings.map((w,i)=><li key={w.code+':'+i}>{w.criterion_id&&<strong>{criteria.find(c=>c.criterion_id===w.criterion_id)?.description??'评分项'}： </strong>}{w.message}</li>)}</ul>:<p>请结合原作答核对评分依据，未出现提示不代表建议已获验证。</p>}
  {data.publication_version>0&&data.items.length>0&&<details><summary>AI 建议与当前发布对照（第 {data.publication_version} 版）</summary><ul>{data.items.map(i=><li key={i.criterion_id}>{criteria.find(c=>c.criterion_id===i.criterion_id)?.description??'评分项'}：建议 {points(i.ai_score)} 分 → 已发布 {i.published_score===null?'无对应项':points(i.published_score)+' 分'}</li>)}</ul></details>}
 </section>
}
