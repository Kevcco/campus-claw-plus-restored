import type { AssignmentClient } from '../assignments/client'
import type { Principal } from '../auth/client'
import { AuthError } from '../auth/client'
import { AssignmentList, AssignmentCreate, AssignmentView, SubmissionView } from '../assignments/Pages'
import type { Assignment, Submission, Task } from '../assignments/contracts'
import '../app.css'
import '../polish.css'

// AFF-SC-01/02/06: explicit sample build only, never a production identity.
export function AssignmentSample({ page, state, teacher, long }: { page: string; state: string; teacher: boolean; long: boolean }) {
  const principal: Principal = { user_id: '4', class_id: '2', role: teacher ? 'teacher' : 'student', session_id: 'a'.repeat(32), session_version: 1, expires_at: '2030-01-01T00:00:00.000Z' }
  const assignment: Assignment = { id: '9223372036854775807', class_id: '2', teacher_id: '3', title: '作业样板边界标题 · 阅读与思考' + (long ? '𠮷📚'.repeat(70) : ''), description: '阅读本周课堂材料，说明你的观点。\n请结合一个具体例子，保留推导过程。', deadline: '2030-11-20T15:59:00.000Z', version: 1, created_at: '2026-11-18T07:00:00.000Z' }
  const submission: Submission = { id: '9223372036854775806', assignment_id: assignment.id, assignment_version: 1, student_id: '4', task_id: '9223372036854775805', answer: '  我的原答案\n保留换行、𠮷📚和空白。' + (long ? '\n长答案'.repeat(100) : ''), created_at: '2026-11-18T07:30:00.000Z' }
  const task: Task = { task_id: submission.task_id, submission_id: submission.id, status: 'pending', attempt: 0, execution_epoch: 0, version: 1, cancel_requested: false, error: null, created_at: submission.created_at, updated_at: submission.created_at }
  async function read<T>(data: T): Promise<T> {
    if (state === 'loading') return new Promise(() => {})
    if (state === 'error') throw new AuthError(503, '服务暂不可用，请稍后重试。')
    return data
  }
  const client: AssignmentClient = {
    preview:async()=>{throw new AuthError(404,'样板没有原文件。')},
    transcription:async()=>({state:'none',version:0,text:'',model_text:'',reason:'',editable:false,available:false}),
    files: () => read([]), upload: async () => { throw new AuthError(503,'样板不保存文件。') },
    file: async () => { throw new AuthError(404,'样板没有原文件。') }, removeFile: async () => {},
    list: () => read({ items: state === 'empty' ? [] : [assignment], page: 1, page_size: 20, total: state === 'empty' ? 0 : 1 }),
    detail: () => read(assignment), create: () => read(assignment),
    submissions: () => read({ items: state === 'empty' ? [] : [submission], page: 1, page_size: 20, total: state === 'empty' ? 0 : 1 }),
    submission: () => read(submission), task: () => read(task),
    submit: () => read({ submission_id: submission.id, task_id: submission.task_id, status: 'pending' as const }), action: () => read(task),
  }
  return <div className="account-layout"><header className="topbar"><span className="app-brand">CampusClawPlus</span><span>班级 2</span></header><div className="workspace"><nav aria-label="应用导航"><a href="#">工作台</a><a href="#">资料</a><a href="#" aria-current="page">作业</a><a href="#">账号与班级</a></nav><main className="account-content">
    {page === 'assignment-new' ? <AssignmentCreate client={client} principal={principal} /> : page === 'assignment-detail' ? <AssignmentView client={client} principal={principal} id={assignment.id} /> : page === 'submission-detail' ? <SubmissionView client={client} principal={principal} id={submission.id} /> : <AssignmentList client={client} principal={principal} />}
  </main></div></div>
}
