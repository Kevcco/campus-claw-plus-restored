import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { AccountSample, LoginSample } from '../components/IdentitySamples'
import type { SampleState } from '../components/IdentitySamples'
import { MaterialSample } from './MaterialSamples'
import type { MaterialState } from './MaterialSamples'
import { DocumentSample } from './DocumentSamples'
import { AssignmentSample } from './AssignmentSamples'
import { OCRSample } from './OCRSamples'
import { OCRLive } from './OCRLive'
import '../sample-theme.css'

declare const __SAMPLES_BUILD__: boolean
if (!__SAMPLES_BUILD__) throw new Error('Samples are test-only')
const FrontendPolish = lazy(() => import('./FrontendPolish').then(module => ({ default: module.FrontendPolish })))
const params = new URLSearchParams(location.search)
const state: SampleState = params.get('state') === 'loading' ? 'loading' : params.get('state') === 'error' ? 'error' : 'normal'
const root = document.getElementById('root')
if (!root) throw new Error('Missing sample root')
const page = params.get('page')
if (page === 'ocr-live' && /^[1-9][0-9]{0,18}$/.test(params.get('document') ?? '')) {
  createRoot(root).render(<><aside className="sample-banner">隔离真实验收 · 临时班级与真实接口 · 不连接本机正式库</aside><OCRLive documentId={params.get('document')!} otherClass={params.get('other_class') ?? undefined} /></>)
} else if (page === 'ocr') {
  createRoot(root).render(<><aside className="sample-banner">样板审查 · 隔离合成数据 · OCR校对候选，未接生产服务</aside><OCRSample state={params.get('state') ?? 'normal'} teacher={params.get('role') !== 'student'} long={params.get('long') === '1'} /></>)
} else if (page && ['assignments', 'assignment-new', 'assignment-detail', 'submission-detail'].includes(page)) {
  createRoot(root).render(<><aside className="sample-banner">样板审查 · 隔离合成数据 · 作业页面</aside><AssignmentSample page={page} state={params.get('state') ?? 'normal'} teacher={params.get('role') !== 'student'} long={params.get('long') === '1'} /></>)
} else {
const materials = page === 'materials' || page === 'material-detail'
const materialState: MaterialState = params.get('state') === 'empty' ? 'empty' : state
const documents = page === 'documents' || page === 'document-detail' || page === 'document-upload'
createRoot(root).render(<><aside className="sample-banner">样板审查 · 隔离合成数据 · 未连接真实认证或资料服务</aside>{page === 'polish-login' || page === 'polish-workspace' || page === 'polish-list' ? <Suspense fallback={null}><FrontendPolish page={page === 'polish-login' ? 'login' : page === 'polish-workspace' ? 'workspace' : 'list'} teacher={params.get('role') !== 'student'} /></Suspense> : documents ? <DocumentSample page={page} state={materialState} role={params.get('role') === 'student' ? 'student' : 'teacher'} long={params.get('long') === '1'} recordId={params.get('document')} unit={params.get('unit')} /> : materials ? <MaterialSample state={materialState} role={params.get('role') === 'student' ? 'student' : 'teacher'} detail={page === 'material-detail'} long={params.get('long') === '1'} recordId={params.get('material')} /> : page === 'account' ? <AccountSample state={state} long={params.get('long') === '1'} /> : <LoginSample state={state} />}</>)
}
