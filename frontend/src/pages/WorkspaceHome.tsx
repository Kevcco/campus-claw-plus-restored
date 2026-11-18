import type { Principal } from '../auth/client'
import { Link } from '../components/ui'

function Book() {
  return <svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M8 9c6-2 11-1 16 3 5-4 10-5 16-3v29c-6-2-11-1-16 3-5-4-10-5-16-3V9Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M24 12v29M13 17l6 1M13 24l6 1M29 18l6-1M29 25l6-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
}

export function PublicHome({ signedIn }: { signedIn: boolean }) {
  return <div className="system-home">
    <header className="system-header"><Link className="system-brand" to="/"><Book /><span>CampusClawPlus</span></Link><Link to={signedIn ? '/app' : '/login'}>{signedIn ? '进入工作台' : '登录'}</Link></header>
    <main className="system-main">
      <section className="system-intro"><div><p className="system-subtitle">班级资料工作区</p><h1>把课堂资料，<br />放在一起。</h1><p className="system-description">上传学习材料，查找正文关键词，<br className="wide-break" />带着出处回到原文。</p><Link className="system-primary" to={signedIn ? '/app' : '/login'}>{signedIn ? '进入工作台' : '登录并进入班级'}</Link><p className="muted help">使用任课教师提供的账号，资料按班级独立管理。</p></div><aside className="system-notebook"><Book /><h2>从一份资料开始</h2><ol><li><strong>上传</strong><span>TXT、文本型 PDF、普通 Word 文档</span></li><li><strong>查找</strong><span>按正文关键词找到相关内容</span></li><li><strong>核对</strong><span>查看原文出处，下载原始文件</span></li></ol></aside></section>
      <section className="system-audience" aria-label="使用方式"><div><h2>教师准备资料</h2><p>上传本班材料，查看解析状态，处理失败的上传。</p></div><div><h2>学生查阅资料</h2><p>在本班资料中搜索，核对页码或逻辑块，下载原件。</p></div></section>
    </main><footer className="system-footer">CampusClawPlus · 课堂资料，随时查阅。</footer>
  </div>
}

export function WorkspaceHome({ principal }: { principal: Principal }) {
  const teacher = principal.role === 'teacher'
  return <div className="workspace-home"><div className="workspace-intro"><p className="system-subtitle">{teacher ? '教师工作区' : '学生工作区'} · 班级 {principal.class_id}</p><h1>今天，从资料开始。</h1><p className="muted">{teacher ? '准备课程材料，让学生从关键词找到原文。' : '查找本班学习材料，带着问题核对原文。'}</p></div>
    <section className="workspace-resources" aria-label="班级资料入口"><article><span className="resource-format">TXT</span><h2>文本资料</h2><p>课堂笔记、阅读摘录和文字讲义。按关键词搜索，直接查看正文出处。</p><div className="workspace-links"><Link className="system-primary" to="/app/materials">查看文本资料</Link>{teacher && <Link to="/app/materials/upload">上传文本资料</Link>}</div></article><article><span className="resource-format">PDF / Word</span><h2>PDF与Word资料</h2><p>保留原始文件，解析后检索正文。PDF 按页定位，Word 按逻辑块定位。</p><div className="workspace-links"><Link className="system-primary" to="/app/materials/documents">查看PDF与Word资料</Link>{teacher && <Link to="/app/materials/documents/upload">上传PDF与Word</Link>}</div></article></section>
    <section className="workspace-guide"><h2>{teacher ? '上传之后怎么用' : '找到资料之后怎么用'}</h2><p>{teacher ? '上传 PDF 或 Word 后，页面会显示解析进度。显示“可检索”后，学生即可搜索、查看出处和下载。' : '输入正文关键词，点击搜索结果回到原文；也可以在详情页下载原始文件。'}</p><p className="muted help">扫描 PDF 会显示“待文字识别”，当前支持的 Word 格式为 .docx。</p></section>
    <section className="workspace-account"><div><h2>账号与班级</h2><p className="muted">{teacher ? '核对当前身份，或切换到你任教的其他班级。' : '核对当前身份与所属班级，或退出登录。'}</p></div><Link to="/app/account">管理账号与班级</Link></section>
  </div>
}
