import { parseAssignment, parseSubmission, parseAccepted, parseTask, parsePage, validateCreate, validateSubmit, parseAnswerFile, parseTranscription, validateBytes } from './contracts.ts'
import type { CreateInput, SubmitInput } from './contracts.ts'
import { validId } from '../shared/values.ts'

export type AssignmentRequest = (path: string, success: number, signal?: AbortSignal, body?: object, key?: string, role?: 'teacher' | 'student', method?: 'GET' | 'POST' | 'PUT', maximum?: number) => Promise<unknown>
export function createAssignmentClient(request: AssignmentRequest, invalid: (message: string) => Error) {
  const id = (value: string) => { if (!validId(value)) throw invalid('资源ID无效。') }
  const page = (n: number) => { if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw invalid('页码无效。') }
  const checked = <T>(run: () => T): T => { try { return run() } catch (e) { throw invalid(e instanceof Error ? e.message : '输入无效。') } }
  return {
    async preview(value:string,n:number,signal?:AbortSignal){
      if(!/^[a-f0-9]{32}$/.test(value)||!Number.isInteger(n)||n<1||n>12)throw invalid('附件或页码无效。')
      const result=await request(`/api/v1/assignment-files/${value}/preview?page=${n}`,200,signal,undefined,undefined,undefined,'GET',13*1024*1024)
      const p=result as {file_id:string;original_sha256:string;page:number;total_pages:number;sha256:string;png_base64:string}
      if(!p||p.file_id!==value||p.page!==n||!Number.isInteger(p.total_pages)||p.total_pages<n||p.total_pages>12||!/^[a-f0-9]{64}$/.test(p.sha256)||!/^[a-f0-9]{64}$/.test(p.original_sha256)||typeof p.png_base64!=='string'||p.png_base64.length>12*1024*1024)throw invalid('原件预览响应无效。')
      return p
    },
    async transcription(value:string,action:'read'|'start'|'edit'='read',body?:{version:number;text:string},signal?:AbortSignal){
      if(!/^[a-f0-9]{32}$/.test(value))throw invalid('附件编号无效。')
      if(action==='edit'&&(!body||!Number.isSafeInteger(body.version)||body.version<1||[...body.text].length>20000))throw invalid('识别文字或版本无效。')
      if(body)validateBytes(body)
      return parseTranscription(await request(`/api/v1/assignment-files/${value}/transcription`,200,signal,action==='read'?undefined:action==='start'?{}:body,undefined,action==='read'?undefined:'student',action==='edit'?'PUT':action==='start'?'POST':'GET'))
    },
    async files(value: string, submitted: boolean, signal?: AbortSignal) {
      id(value)
      const result = await request(`/api/v1/${submitted ? 'submissions' : 'assignments'}/${value}/files`, 200, signal)
      if (!Array.isArray(result) || result.length > 6) throw invalid('附件列表无效。')
      return result.map(parseAnswerFile)
    },
    async upload(value: string, version: number, file: File, signal?: AbortSignal) {
      id(value)
      if (!/\.(png|jpe?g|pdf|docx|txt)$/i.test(file.name) || file.size < 1 || file.size > 4*1024*1024) throw invalid('请选择 4 MB 以内的图片、PDF、Word 或 TXT 文件。')
      const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ''
      for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192))
      return parseAnswerFile(await request(`/api/v1/assignments/${value}/files`,200,signal,{name:file.name,data:btoa(binary),assignment_version:version},undefined,'student'))
    },
    async file(value: string, signal?: AbortSignal) {
      if (!/^[a-f0-9]{32}$/.test(value)) throw invalid('附件编号无效。')
      return parseAnswerFile(await request(`/api/v1/assignment-files/${value}`,200,signal,undefined,undefined,undefined,'GET',8*1024*1024))
    },
    async removeFile(value: string, signal?: AbortSignal) {
      if (!/^[a-f0-9]{32}$/.test(value)) throw invalid('附件编号无效。')
      await request(`/api/v1/assignment-files/${value}/remove`,200,signal,{},undefined,'student')
    },
    async list(n = 1, signal?: AbortSignal) { page(n); return parsePage(await request(`/api/v1/assignments?page=${n}&page_size=20`, 200, signal), n, parseAssignment) },
    async detail(value: string, signal?: AbortSignal) { id(value); return parseAssignment(await request(`/api/v1/assignments/${value}`, 200, signal), value) },
    async create(body: CreateInput, signal?: AbortSignal) { checked(() => validateCreate(body)); return parseAssignment(await request('/api/v1/assignments', 201, signal, body, undefined, 'teacher')) },
    async submit(value: string, body: SubmitInput, key: string, signal?: AbortSignal) {
      id(value); checked(() => validateSubmit(body))
      if (!/^[\x20-\x7e]{16,64}$/.test(key)) throw invalid('提交标识无效。')
      return parseAccepted(await request(`/api/v1/assignments/${value}/${body.file_ids?.length ? 'file-submissions' : 'submissions'}`, 202, signal, body, key, 'student'))
    },
    async submissions(value: string, n = 1, signal?: AbortSignal) {
      id(value); page(n)
      const result = parsePage(await request(`/api/v1/assignments/${value}/submissions?page=${n}&page_size=20`, 200, signal), n, parseSubmission)
      if (result.items.some(s => s.assignment_id !== value)) throw invalid('提交与作业不匹配。')
      return result
    },
    async submission(value: string, signal?: AbortSignal) { id(value); return parseSubmission(await request(`/api/v1/submissions/${value}`, 200, signal), value) },
    async task(value: string, signal?: AbortSignal) { id(value); return parseTask(await request(`/api/v1/tasks/${value}`, 200, signal), value) },
    async action(value: string, action: 'retry' | 'cancel', version: number, signal?: AbortSignal) {
      id(value)
      if (!['retry', 'cancel'].includes(action) || !Number.isSafeInteger(version) || version < 1) throw invalid('任务操作或版本无效，请刷新状态。')
      return parseTask(await request(`/api/v1/tasks/${value}/${action}`, 200, signal, { version }, undefined, 'student'), value)
    },
  }
}
export type AssignmentClient = ReturnType<typeof createAssignmentClient>
