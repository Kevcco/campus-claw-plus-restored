import { Link } from '../components/ui'

function Book() {
  return <svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M8 9c6-2 11-1 16 3 5-4 10-5 16-3v29c-6-2-11-1-16 3-5-4-10-5-16-3V9Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M24 12v29M13 17l6 1M13 24l6 1M29 18l6-1M29 25l6-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
}

export function PublicHome({ signedIn }: { signedIn: boolean }) {
  return <div className="system-home">
    <header className="system-header"><Link className="system-brand" to="/"><Book /><span>CampusClawPlus</span></Link><Link to={signedIn ? '/app' : '/login'}>{signedIn ? '进入工作台' : '登录'}</Link></header>
    <main className="system-main">
      <section className="system-intro">
        <div><p className="system-subtitle">高中学习与教学空间</p><h1>从课堂提问，到订正进步</h1>
          <p className="system-description">读一份讲义，带着卡住的那一步向学习助手提问。完成作业后，回到老师的反馈，看看自己的推导或论证可以怎样改进。</p>
          <Link className="system-primary" to={signedIn ? '/app' : '/login'}>{signedIn ? '进入工作台' : '登录并进入班级'}</Link>
          <p className="muted help">请使用班级提供的账号。</p>
        </div>
        <aside className="system-notebook"><Book /><h2>一条连贯的学习路径</h2>
          <dl className="system-formats"><dt>提问</dt><dd>结合资料和原文出处理解问题</dd>
            <dt>作答</dt><dd>提交文字、图片、Word 或 PDF</dd><dt>复习</dt><dd>查看教师发布的反馈，留下自己的订正</dd></dl>
        </aside>
      </section>
      <section className="system-audience" aria-label="使用方式"><div><h2>教师组织教学</h2><p>准备资料、布置作业、核对批改建议，再将确认的反馈发布给学生。</p></div><div><h2>学生完成学习</h2><p>提问、提交作业、查看反馈，在“我的复习”集中处理不同作业的失分项。</p></div></section>
    </main><footer className="system-footer">CampusClawPlus · 让提问、反馈与复习连起来。</footer>
  </div>
}
