import {useEffect,useState} from 'react'
import type {LearningClient} from './client'
import type {FeedbackItem} from './workspace'
import {navigate} from '../components/ui'
export function ReviewNavigation({client,assignment,current}:{client:LearningClient;assignment:string;current:string}){
 const [rows,setRows]=useState<FeedbackItem[]>([]),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();void client.workspace.feedback(c.signal).then(v=>{if(!c.signal.aborted)setRows(v.items.filter(r=>r.assignment_id===assignment))}).catch(()=>{if(!c.signal.aborted)setError('同作业提交导航暂不可用，可返回提交列表。')});return()=>c.abort()},[client,assignment])
 const index=rows.findIndex(r=>r.id===current)
 function go(id:string){if(document.querySelector('[data-review-dirty="true"]')&&!window.confirm('有未保存的分数或点评，确定放弃并切换提交吗？'))return;navigate('/app/submissions/'+id)}
 return <nav className="review-navigation" aria-label="同作业连续批阅"><button disabled={index<=0} onClick={()=>go(rows[index-1].id)}>上一份</button><label>当前提交<select value={current} onChange={e=>go(e.target.value)}>{rows.map(r=><option key={r.id} value={r.id}>提交 {r.id} · 学生 {r.student_id}</option>)}</select></label><button disabled={index<0||index>=rows.length-1} onClick={()=>go(rows[index+1].id)}>下一份</button><span>{index>=0?`${index+1} / ${rows.length}`:error}</span></nav>
}
