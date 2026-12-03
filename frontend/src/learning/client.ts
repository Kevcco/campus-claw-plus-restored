import { AuthError } from '../auth/client.ts'
import { workspaceClient } from './workspace.ts'
import {parseGradingReliability} from './reliability.ts'
import type {VisualSettings,VisualReport} from './VisualGrading'
import type { SessionJSONRequest } from '../auth/client.ts'
import { bounded, object, shape, validId } from '../shared/values.ts'
import { parseCitation } from '../materials/contracts.ts'
import type { Citation } from '../materials/contracts.ts'

export type Criterion = { criterion_id: string; description: string; max_score: number }
export type Rubric = { assignment_version: number; rubric_version: number; criteria: Criterion[] }
export type ReviewedItem = Criterion & { score: number }
export type Review = { version: number; items: ReviewedItem[]; reason: string; total_score: number; max_total: number }
export type Publication = { review: Review; original_answer: string }
export type Suggestion = { items: Array<{ criterion_id: string; score: number; max_score: number; reason: string }>; total_score: number; max_total: number }
export type Grade = { version?: number; criteria: Criterion[]; draft?: Review; published?: Publication; suggestion?: Suggestion }
export type Correction = { version: number; status: 'submitted'; body: string }
export type CorrectionDetail = { publication_version: number; item: ReviewedItem; feedback: string; original_answer: string; correction: Correction | null }
export type SkillReply = { kind: 'hint' | 'explanation' | 'clarification' | 'refusal'; text: string; citations: Citation[] }

const version = (value: unknown, min = 1): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min
const amount = (value: unknown): value is number => version(value, 0) && value <= 100000
const bad = () => new AuthError(0, '服务返回的数据不完整，请重新读取。')
const invalid = (message: string) => new AuthError(400, message)
const exact = (value: unknown, keys: string[]) => object(value) && Object.keys(value).every(key => keys.includes(key))

function criterion(value: unknown): Criterion {
  if (!shape(value, ['criterion_id', 'max_score', 'description']) || !validId(value.criterion_id) ||
    !amount(value.max_score) || !bounded(value.description, 1, 300)) throw bad()
  return { criterion_id: value.criterion_id, max_score: value.max_score, description: value.description }
}

function item(value: unknown): ReviewedItem {
  if (!shape(value, ['criterion_id', 'score', 'max_score', 'description']) || !amount(value.score)) throw bad()
  const standard = criterion({ criterion_id: value.criterion_id, max_score: value.max_score, description: value.description })
  if (value.score > standard.max_score) throw bad()
  return { ...standard, score: value.score }
}

function totals(items: Array<{ criterion_id: string; score: number; max_score: number }>, total: unknown, max: unknown) {
  return items.length >= 1 && items.length <= 8 && new Set(items.map(row => row.criterion_id)).size === items.length &&
    amount(total) && amount(max) && max > 0 && items.reduce((sum, row) => sum + row.score, 0) === total &&
    items.reduce((sum, row) => sum + row.max_score, 0) === max
}

function review(value: unknown): Review {
  if (!shape(value, ['version', 'items', 'reason', 'total_score', 'max_total']) || !version(value.version, 2) ||
    !Array.isArray(value.items) || !bounded(value.reason, 1, 2000)) throw bad()
  const items = value.items.map(item)
  if (!totals(items, value.total_score, value.max_total) || !amount(value.total_score) || !amount(value.max_total)) throw bad()
  return { version: value.version, items, reason: value.reason, total_score: value.total_score, max_total: value.max_total }
}

function publication(value: unknown): Publication {
  if (!shape(value, ['review', 'original_answer']) || !bounded(value.original_answer, 1, 20000)) throw bad()
  return { review: review(value.review), original_answer: value.original_answer }
}

function suggestion(value: unknown, submission: string): Suggestion {
  if (!shape(value, ['schema_version', 'submission_id', 'submission_version', 'rubric_version', 'skill_id', 'skill_version', 'items', 'total_score', 'max_total']) ||
    value.schema_version !== '1' || value.submission_id !== submission || !version(value.submission_version) || !version(value.rubric_version) ||
    value.skill_id !== 'grading' || value.skill_version !== '1' || !Array.isArray(value.items)) throw bad()
  const items = value.items.map(row => {
    if (!shape(row, ['criterion_id', 'score', 'max_score', 'reason', 'citations']) || !validId(row.criterion_id) ||
      !amount(row.score) || !amount(row.max_score) || row.score > row.max_score || !bounded(row.reason, 1, 2000) ||
      !Array.isArray(row.citations) || row.citations.length !== 0) throw bad()
    return { criterion_id: row.criterion_id, score: row.score, max_score: row.max_score, reason: row.reason }
  })
  if (!totals(items, value.total_score, value.max_total) || !amount(value.total_score) || !amount(value.max_total)) throw bad()
  return { items, total_score: value.total_score, max_total: value.max_total }
}

function correction(value: unknown): Correction {
  if (!shape(value, ['version', 'status', 'body']) || !version(value.version) || value.status !== 'submitted' ||
    !bounded(value.body, 1, 4000)) throw bad()
  return { version: value.version, status: value.status, body: value.body }
}

function skillReply(value: unknown, purpose: 'hint' | 'explanation'): SkillReply {
  if (!shape(value, ['kind', 'text', 'citations', 'usage']) ||
    !bounded(value.text, 1, 2000) || !Array.isArray(value.citations) || value.citations.length > (purpose === 'hint' ? 10 : 0)) throw bad()
  const kind = value.kind
  if (kind !== 'hint' && kind !== 'explanation' && kind !== 'clarification' && kind !== 'refusal' ||
    (kind === 'hint' || kind === 'explanation') && kind !== purpose) throw bad()
  if (value.usage !== null && (!shape(value.usage, ['input_tokens', 'output_tokens']) ||
    !version(value.usage.input_tokens, 0) || !version(value.usage.output_tokens, 0))) throw bad()
  return { kind, text: value.text, citations: value.citations.map(parseCitation) }
}

export function createLearningClient(request: SessionJSONRequest, role: () => 'teacher' | 'student') {
  const id = (value: string) => { if (!validId(value)) throw invalid('记录编号无效。'); return value }
  const gradePath = (value: string) => '/api/v1/submissions/' + id(value) + '/grade'
  const correctionPath = (value: string, published: number, criterionId: string) => {
    if (!version(published, 2)) throw invalid('反馈版本无效。')
    return gradePath(value) + '/publications/' + published + '/mistakes/' + id(criterionId) + '/correction'
  }
  async function endpoint(path: string, method: 'GET' | 'POST' | 'PUT', signal?: AbortSignal, body?: object, key?: string, success = 200) {
    try { return await request(path, { method, success, maximum: 1024 * 1024, signal, body, key }) }
    catch (error) {
      if (!(error instanceof AuthError)) throw error
      const messages: Record<number, string> = {
        400: '请核对填写内容和分值。', 403: '当前账号没有执行此操作的权限。',
        409: '记录已变化，请先核对已保存版本。', 503: '当前服务暂不可用，请稍后重新读取。',
      }
      throw new AuthError(error.status, messages[error.status] ?? error.message, error.requestId, error.retryAt, error.fields)
    }
  }
  return {
    async visualSettings(assignment:string,signal?:AbortSignal):Promise<VisualSettings> {
      return parseVisualSettings(await endpoint('/api/v1/assignments/'+id(assignment)+'/visual-grading','GET',signal))
    },
    async gradingRoute(submission:string,signal?:AbortSignal){
      const v=await endpoint('/api/v1/submissions/'+id(submission)+'/grading-route','GET',signal)
      if(!shape(v,['mode','reason','policy','files','pages','complete','assignment_id'])||typeof v.assignment_id!=='string'||!['ocr','vision','manual'].includes(String(v.mode))||typeof v.reason!=='string'||typeof v.policy!=='string'||!Number.isSafeInteger(v.files)||!Number.isSafeInteger(v.pages)||typeof v.complete!=='boolean')throw bad()
      return v as {mode:string;reason:string;policy:string;files:number;pages:number;complete:boolean;assignment_id:string}
    },
    async gradingRouteRecord(submission:string,signal?:AbortSignal){
      const v=await endpoint('/api/v1/submissions/'+id(submission)+'/grading-route-record','GET',signal)
      if(!shape(v,['record']))throw bad()
      if(v.record===null)return null
      const r=v.record
      if(!shape(r,['mode','reason','policy','files','pages','complete'])||!['ocr','vision','manual'].includes(String(r.mode))||typeof r.reason!=='string'||typeof r.policy!=='string'||!Number.isSafeInteger(r.files)||!Number.isSafeInteger(r.pages)||typeof r.complete!=='boolean')throw bad()
      return r as {mode:string;reason:string;policy:string;files:number;pages:number;complete:boolean}
    },
    async setVisualSettings(assignment:string,mode:string,expected:number,signal?:AbortSignal):Promise<VisualSettings> {
      return parseVisualSettings(await endpoint('/api/v1/assignments/'+id(assignment)+'/visual-grading','PUT',signal,{mode,expected_version:expected}))
    },
    async gradingReliability(submission:string,signal?:AbortSignal) {
      if(!validId(submission))throw new Error('提交编号无效。')
      return parseGradingReliability(await request('/api/v1/submissions/'+submission+'/grading-reliability',{method:'GET',signal,success:200,maximum:128*1024}))
    },
    async visualReport(submission:string,signal?:AbortSignal):Promise<VisualReport|null> {
      const value=await endpoint('/api/v1/submissions/'+id(submission)+'/visual-report','GET',signal)
      if(!shape(value,['report']))throw bad()
      if(value.report===null)return null
      const r=value.report
      if(!shape(r,['model','mode','status','reason','transcription','pages','evidence','usage'])||typeof r.model!=='string'||r.model.length<1||r.model.length>200||r.mode!=='vision'||!['suggestion','manual_review'].includes(String(r.status))||typeof r.reason!=='string'||typeof r.transcription!=='string'||!Array.isArray(r.pages)||r.pages.length>12||!Array.isArray(r.evidence)||r.evidence.length>32)throw bad()
      for(const p of r.pages){
        if(!(shape(p,['file_id','page','sha256'])||shape(p,['file_id','page','sha256','geometry']))||typeof p.file_id!=='string'||!/^[a-f0-9]{32}$/.test(p.file_id)||!Number.isSafeInteger(p.page)||Number(p.page)<1||Number(p.page)>12||typeof p.sha256!=='string'||!/^[a-f0-9]{64}$/.test(p.sha256))throw bad()
        if(p.geometry!==undefined){const g=p.geometry;if(!shape(g,['original_width','original_height','width','height','text_only'])||typeof g.text_only!=='boolean'||!['original_width','original_height','width','height'].every(k=>typeof g[k]==='number'&&Number.isFinite(g[k])&&Number(g[k])>0)||!Number.isInteger(g.width)||!Number.isInteger(g.height)||Number(g.width)*Number(g.height)>2000000)throw bad()}
      }
      for(const e of r.evidence)if(!shape(e,['criterion_id','file_id','page','quote'])||!validId(e.criterion_id)||typeof e.quote!=='string'||!r.pages.some(p=>p.file_id===e.file_id&&p.page===e.page))throw bad()
      return r as VisualReport
    },
    workspace: workspaceClient(request),
    async createConversation(signal?: AbortSignal) {
      const value = await endpoint('/api/v1/conversations', 'POST', signal, undefined, undefined, 201)
      if (!shape(value, ['conversation_id']) || !validId(value.conversation_id)) throw bad()
      return value.conversation_id
    },
    async turn(conversation: string, turn: string, signal?: AbortSignal) {
      return endpoint('/api/v1/conversations/' + id(conversation) + '/turns/' + id(turn), 'GET', signal)
    },
    async cancelTurn(conversation: string, turn: string, signal?: AbortSignal) {
      const value = await request('/api/v1/conversations/' + id(conversation) + '/turns/' + id(turn) + '/cancel',
        { method: 'POST', success: [200, 202], maximum: 16384, signal })
      if (!shape(value, ['turn_id', 'status']) || value.turn_id !== turn || !['cancel_requested', 'cancelled'].includes(value.status as string)) throw bad()
      return value.status as 'cancel_requested' | 'cancelled'
    },
    async checkArithmetic(conversation: string, question: string, signal?: AbortSignal) {
      const value = await endpoint('/api/v1/conversations/' + id(conversation) + '/tools/check-arithmetic-step', 'POST', signal, { question })
      if (!shape(value, ['content', 'isError']) || typeof value.isError !== 'boolean' ||
        !Array.isArray(value.content) || value.content.length !== 1) throw bad()
      const text = value.content[0]
      if (!shape(text, ['type', 'text']) || text.type !== 'text' || !bounded(text.text, 1, 8000)) throw bad()
      return text.text
    },
    async guide(conversation: string, question: string, requestKey: string, signal?: AbortSignal) {
      return skillReply(await endpoint('/api/v1/conversations/' + id(conversation) + '/skills/guided-solving', 'POST', signal,
        { request_key: requestKey, question }), 'hint')
    },
    async explain(submission: string, published: number, criterionId: string, requestKey: string, signal?: AbortSignal) {
      if (role() !== 'student') throw new AuthError(403, '只有学生本人可以查看错题讲解。')
      const path = correctionPath(submission, published, criterionId).replace(/\/correction$/, '/explanation')
      return skillReply(await endpoint(path, 'POST', signal, { request_key: requestKey }), 'explanation')
    },
    async rubric(assignment: string, signal?: AbortSignal): Promise<Rubric> {
      if (role() !== 'teacher') throw new AuthError(403, '只有作业教师可以查看评分标准。')
      const result = await endpoint('/api/v1/assignments/' + id(assignment) + '/rubric', 'GET', signal)
      if (!shape(result, ['assignment_version','rubric_version','criteria']) || !version(result.assignment_version) ||
        !version(result.rubric_version,0) || !Array.isArray(result.criteria)) throw bad()
      const criteria = result.criteria.map(criterion)
      const total = criteria.reduce((sum,row)=>sum+row.max_score,0)
      if (result.rubric_version===0 ? criteria.length!==0 : criteria.length<1 || criteria.length>8 || total<=0 || total>100000 || new Set(criteria.map(row=>row.criterion_id)).size!==criteria.length) throw bad()
      return {assignment_version:result.assignment_version,rubric_version:result.rubric_version,criteria}
    },
    async updateRubric(assignment: string, assignmentVersion: number, expectedVersion: number, criteria: Criterion[], signal?: AbortSignal) {
      if (role() !== 'teacher') throw new AuthError(403, '只有作业教师可以修改评分标准。')
      const result = await endpoint('/api/v1/assignments/' + id(assignment) + '/rubric', 'PUT', signal,
        {assignment_version:assignmentVersion,expected_rubric_version:expectedVersion,criteria})
      if (!shape(result,['assignment_version','rubric_version','criteria']) || result.assignment_version!==assignmentVersion || result.rubric_version!==expectedVersion+1 || !Array.isArray(result.criteria)) throw bad()
      const returned=result.criteria.map(criterion)
      if(returned.length!==criteria.length || returned.some((row,i)=>row.criterion_id!==criteria[i].criterion_id || row.description!==criteria[i].description || row.max_score!==criteria[i].max_score)) throw bad()
    },
    async setRubric(assignment: string, assignmentVersion: number, criteria: Criterion[], signal?: AbortSignal) {
      if (role() !== 'teacher') throw new AuthError(403, '只有教师可以设置评分标准。')
      const result = await endpoint('/api/v1/assignments/' + id(assignment) + '/rubric', 'POST', signal,
        { assignment_version: assignmentVersion, criteria }, undefined, 201)
      if (!shape(result, ['assignment_version', 'rubric_version']) || result.assignment_version !== assignmentVersion || result.rubric_version !== 1) throw bad()
    },
    async grade(submission: string, signal?: AbortSignal): Promise<Grade> {
      const teacher = role() === 'teacher'
      const value = await endpoint(gradePath(submission), 'GET', signal)
      if (!object(value) || value.submission_id !== submission) throw bad()
      if (!teacher) {
        if (!shape(value, ['submission_id', 'published'])) throw bad()
        return { criteria: [], published: publication(value.published) }
      }
      if (!exact(value, ['submission_id', 'version', 'criteria', 'draft', 'suggestion', 'published']) || !version(value.version)) throw bad()
      if (value.criteria !== undefined && (!Array.isArray(value.criteria) || value.criteria.length < 1 || value.criteria.length > 8)) throw bad()
      const criteria = Array.isArray(value.criteria) ? value.criteria.map(criterion) : []
      const draft = value.draft === undefined ? undefined : review(value.draft)
      if (draft?.version !== (value.version === 1 ? undefined : value.version)) throw bad()
      return { version: value.version, criteria, draft, suggestion: value.suggestion === undefined ? undefined : suggestion(value.suggestion, submission),
        published: value.published === undefined ? undefined : publication(value.published) }
    },
    async saveReview(submission: string, expected: number, items: Array<{ criterion_id: string; score: number }>, reason: string, signal?: AbortSignal) {
      if (role() !== 'teacher') throw new AuthError(403, '只有教师可以复核。')
      const saved = review(await endpoint(gradePath(submission), 'PUT', signal, { expected_version: expected, items, reason }))
      if (saved.version !== expected + 1) throw bad()
      return saved
    },
    async publish(submission: string, expected: number, signal?: AbortSignal) {
      if (role() !== 'teacher') throw new AuthError(403, '只有教师可以发布。')
      const saved = publication(await endpoint(gradePath(submission) + '/publish', 'POST', signal, { expected_version: expected }))
      if (saved.review.version !== expected) throw bad()
      return saved
    },
    async correction(submission: string, published: number, criterionId: string, signal?: AbortSignal): Promise<CorrectionDetail> {
      const value = await endpoint(correctionPath(submission, published, criterionId), 'GET', signal)
      if (!shape(value, ['publication_version', 'item', 'feedback', 'original_answer', 'correction']) ||
        value.publication_version !== published || !bounded(value.feedback, 1, 2000) || !bounded(value.original_answer, 1, 20000)) throw bad()
      const mistake = item(value.item)
      if (mistake.criterion_id !== criterionId || mistake.score >= mistake.max_score) throw bad()
      return { publication_version: published, item: mistake, feedback: value.feedback, original_answer: value.original_answer,
        correction: value.correction === null ? null : correction(value.correction) }
    },
    async saveCorrection(submission: string, published: number, criterionId: string, expected: number, text: string, key: string, signal?: AbortSignal) {
      if (role() !== 'student') throw new AuthError(403, '只有学生本人可以订正。')
      const saved = correction(await endpoint(correctionPath(submission, published, criterionId), 'PUT', signal, { expected_version: expected, body: text }, key))
      if (saved.version !== expected + 1 || saved.body !== text) throw bad()
      return saved
    },
  }
}

function parseVisualSettings(v:unknown):VisualSettings {
 if(!shape(v,['mode','version','available','auto_available'])||!['ocr','vision','auto'].includes(String(v.mode))||!Number.isSafeInteger(v.version)||Number(v.version)<0||typeof v.available!=='boolean'||typeof v.auto_available!=='boolean')throw bad()
 return v as VisualSettings
}
export type LearningClient = ReturnType<typeof createLearningClient>
