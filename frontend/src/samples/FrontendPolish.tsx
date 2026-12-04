import { useState } from 'react'
import { ExperienceAccounts } from '../components/ExperienceAccounts'
import { WorkspaceOverview } from '../components/WorkspaceOverview'
import '../app.css'
import '../materials/materials.css'
import '../documents/documents.css'
import '../polish.css'

type PreviewPage = 'login' | 'workspace' | 'list'
export function FrontendPolish({ page, teacher }: { page: PreviewPage; teacher: boolean }) {
  const [chosen, setChosen] = useState(false)
  if (page === 'login') return <main className="login-layout"><div className="login-content">
    <span className="app-brand">CampusClawPlus</span><h1>登录你的账号</h1>
    <form className="panel" onSubmit={e => { e.preventDefault(); setChosen(true) }}>
      <label htmlFor="preview-user">用户名</label><input id="preview-user" autoComplete="off"/>
      <label htmlFor="preview-pass">密码</label><input id="preview-pass" type="password" autoComplete="off"/>
      <button className="primary">登录</button>
    </form><ExperienceAccounts disabled={false} onSelect={() => setChosen(true)} />
    {chosen && <p role="status">样板已响应，未发起登录。</p>}
  </div></main>
  const role = teacher ? 'teacher' : 'student'
  const current = page === 'list' ? '资料' : '工作台'
  return <><header className="topbar"><b>CampusClawPlus</b><span>{teacher ? '教师' : '学生'} · 班级ID 1</span></header>
    <div className="workspace"><nav aria-label="应用导航">{['工作台','资料','账号与班级'].map(title =>
      <a key={title} aria-current={current === title ? 'page' : undefined}>{title}</a>)}</nav>
    <main className="account-content">{page === 'workspace'
      ? <WorkspaceOverview principal={{ user_id: '1', role, class_id: '1', session_id: 'sample', session_version: 1, expires_at: '' }}
          client={{ workspace: { overview: async () => ({ materials: 3, assignments: 0, submissions: 0, outstanding: 0, students: teacher ? 12 : 0, class_name: '示例课堂', activities: [] }) } }} />
      : <div className="materials-page"><div className="material-title-row"><h1>班级资料</h1>{teacher && <button>上传资料</button>}</div>
        <form className="material-search" onSubmit={e => e.preventDefault()}><div className="material-search-field"><label htmlFor="preview-query">正文关键词</label><input id="preview-query" placeholder="输入关键词查找原文" /></div><button>搜索</button></form>
        <section className="material-results"><h2>本班资料</h2><ul className="material-list">
          <li><div><strong>课堂讨论与阅读笔记</strong><p className="muted">TXT · 8 KiB</p></div><span>可检索</span></li>
          <li><div><strong>教学参考讲义</strong><p className="muted">PDF · 128 KiB</p></div><span>可检索</span></li>
          <li><div><strong>课堂练习与小结</strong><p className="muted">Word · 32 KiB</p></div><span>可检索</span></li>
        </ul></section></div>}</main></div></>
}
