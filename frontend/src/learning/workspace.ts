import { parsePersonalModel } from './personal-model-contracts.ts'
import type { PersonalModel, ModelSave } from './personal-model-contracts.ts'
import type { SessionJSONRequest } from '../auth/client.ts'
import { object, validId } from '../shared/values.ts'
import { journeysClient } from './journeys.ts'
import { insightsClient } from './insights.ts'
import { practiceClient } from './practice.ts'
import { rechecksClient } from './rechecks.ts'
import { parseEvidence } from './evidence.ts'
import type { AnswerCorrection } from './evidence.ts'
import { personalMaterialsClient } from '../materials/personal-materials.ts'
import { assignmentLabelsClient } from './assignment-labels.ts'
import { subjectCatalogClient } from './subjects.ts'

export type SkillPackage = { id: string; version: number; equipped_version: number; description: string; example: string; output: string; resources: Array<{path:string;text:string}>;required_tools?:string[] }
export type Preference = { name: string; value: string; enabled: boolean; package?: SkillPackage }
export const newSkillPackage = ():SkillPackage => ({id:'',version:0,equipped_version:0,description:'',example:'',output:'',resources:[]})
export type FeedbackItem = {id:string;assignment_id:string;title:string;student_id:string;state:'processing'|'review'|'publish'|'published'|'failed';task_state:string;publication_version:number;unread:boolean;corrections:number;can_review:boolean}
export type FeedbackQueue = {items:FeedbackItem[];counts:Record<string,number>;next:string}
export type Profile = { version: number; prompt: string; grade: string; progress: string; topics: string; skills: Preference[]; tools: Preference[]; visual_mode?: 'ocr'|'vision' }
export type SkillSelection = {id:string;name:string;version:number}
export type HistoryTurn = { error_code?:string; skills?:SkillSelection[]|null;id: string; question: string; answer: string; status: 'completed' | 'generating' | 'failed' | 'partial' | 'cancelled' }
export type Overview = { materials:number; assignments:number; submissions:number; outstanding:number; students:number; class_name:string; activities:Array<{id:string;title:string;deadline:string;submissions:number}> }
export type DiscoveredTool = {name:string;description:string}
export type LearningNote = {topic:string;source:string;evidence:string;submission_id?:string;publication_version?:number;original_topic?:string;correction_version?:number;confirmed?:boolean}
type Conversation = { id: string; title: string }
export type ExternalTool={name:string;description:string;inputSchema:Record<string,unknown>}
export type ExternalConnection={id:string;version:number;name:string;endpoint:string;auth_mode:string;state:string;enabled:boolean;tools:ExternalTool[];digest:string;selected:string[]}
export type ConnectionInput={id:string;version:number;name:string;endpoint:string;credential?:{mode:string;header:string;secret:string}}
export type AgentStep={number:number;kind:string;name:string;state:string;summary:string;duration_ms:number}
export type ExternalConsent={connection_id:string;version:number;catalogue:string;digest:string;tool:string;arguments:Record<string,unknown>;approved:boolean;name:string;endpoint:string}
function connection(v:unknown):ExternalConnection{
 if(!object(v)||!['id','name','endpoint','auth_mode','state','digest'].every(k=>typeof v[k]==='string')||!Number.isSafeInteger(v.version)||typeof v.enabled!=='boolean'||!Array.isArray(v.selected)||!v.selected.every(t=>typeof t==='string')||!Array.isArray(v.tools)||!v.tools.every(t=>object(t)&&typeof t.name==='string'&&typeof t.description==='string'&&object(t.inputSchema)))throw invalid()
 return v as ExternalConnection
}
const invalid = () => new Error('学习空间返回的数据格式有误。')
function preferences(x: unknown): x is Preference[] {
  return Array.isArray(x) && x.every(i => object(i) && typeof i.name === 'string' && typeof i.value === 'string' && typeof i.enabled === 'boolean' && (i.package===undefined || object(i.package)&&typeof i.package.id==='string'&&/^[a-f0-9]{32}$/.test(i.package.id)&&Number.isSafeInteger(i.package.version)&&Number(i.package.version)>0&&Number.isSafeInteger(i.package.equipped_version)&&Number(i.package.equipped_version)>0&&['description','example','output'].every(k=>typeof (i.package as Record<string,unknown>)[k]==='string')&&(i.package.required_tools===undefined||Array.isArray(i.package.required_tools)&&i.package.required_tools.length<=16&&i.package.required_tools.every(t=>typeof t==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(t)))&&Array.isArray(i.package.resources)&&i.package.resources.every(r=>object(r)&&typeof r.path==='string'&&typeof r.text==='string')))
}
function profile(x: unknown): Profile {
	if (object(x) && x.visual_mode !== undefined && x.visual_mode !== 'ocr' && x.visual_mode !== 'vision') throw invalid()
  if (!object(x) || !Number.isSafeInteger(x.version) || !['prompt','grade','progress','topics'].every(k => typeof x[k] === 'string') || !preferences(x.skills) || !preferences(x.tools)) throw invalid()
  return x as Profile
}
import {parseEvidenceReview} from './reliability.ts'
export function workspaceClient(request: SessionJSONRequest) {
  const call = (path: string, method: 'GET'|'POST'|'PUT', signal?: AbortSignal, body?: object) =>
    request('/api/v1/learning-workspace/' + path, { method, signal, body, success: 200, maximum: 10 * 1024 * 1024 })
  const cursor = (before?: string) => before && validId(before) ? '?before=' + before : ''
  return {
    personalMaterials: personalMaterialsClient(request),
    assignmentLabels: assignmentLabelsClient(request),
    subjects: subjectCatalogClient(request),
    rechecks: rechecksClient(request),
    async evidenceReview(conversation:string,turn:string,signal?:AbortSignal){
      if(!validId(conversation)||!validId(turn))throw invalid()
      return parseEvidenceReview(await call(conversation+'/'+turn+'/evidence-review','GET',signal))
    },
    async evidence(conversation:string,turn:string,signal?:AbortSignal){
      if(!validId(conversation)||!validId(turn))throw invalid()
      return parseEvidence(await call(conversation+'/'+turn+'/evidence','GET',signal))
    },
    async correctAnswer(conversation:string,turn:string,value:AnswerCorrection,signal?:AbortSignal){
      if(!validId(conversation)||!validId(turn))throw invalid()
      return parseEvidence(await call(conversation+'/'+turn+'/evidence','PUT',signal,value))
    },
    async models(signal?:AbortSignal) {const v=await call('models','GET',signal);if(!Array.isArray(v)||v.length!==3)throw invalid();const rows=v.map(parsePersonalModel);if(new Set(rows.map(r=>r.purpose)).size!==3)throw invalid();return rows},
    async saveModel(input:ModelSave,signal:AbortSignal) {return parsePersonalModel(await call('models','PUT',signal,input))},
    async modelAction(model:PersonalModel,action:'test'|'enable'|'disable'|'delete',signal:AbortSignal) {return parsePersonalModel(await call('models/'+model.purpose+'/'+action,'POST',signal,{version:model.version,...(action==='test'?{request_id:crypto.randomUUID().replaceAll('-','')}:{})}))},
    journeys: journeysClient(request),
    insights: insightsClient(request),
    practice: practiceClient(request),
    async connections(signal?:AbortSignal){const v=await call('connections','GET',signal);if(!Array.isArray(v))throw invalid();return v.map(connection)},
    async saveConnection(input:ConnectionInput){return connection(await call('connections','PUT',undefined,input))},
    async testConnection(c:ExternalConnection){return connection(await call('connections/'+c.id+'/test','POST',undefined,{version:c.version}))},
    async selectConnection(c:ExternalConnection,selected:string[],enabled:boolean){return connection(await call('connections/'+c.id+'/select','POST',undefined,{version:c.version,selected,enabled}))},
    async deleteConnection(c:ExternalConnection){await call('connections/'+c.id+'/delete','POST',undefined,{version:c.version,selected:[],enabled:false})},
    async steps(conversation:string,turn:string,signal?:AbortSignal):Promise<AgentStep[]>{
      if(!validId(conversation)||!validId(turn))throw invalid();const v=await call(conversation+'/'+turn+'/steps','GET',signal)
      if(!Array.isArray(v)||!v.every(s=>object(s)&&Number.isSafeInteger(s.number)&&['kind','name','state','summary'].every(k=>typeof s[k]==='string')&&Number.isSafeInteger(s.duration_ms)))throw invalid();return v as AgentStep[]
    },
    async consents(conversation:string,signal?:AbortSignal):Promise<ExternalConsent[]>{
      if(!validId(conversation))throw invalid();const v=await call(conversation+'/consents','GET',signal)
      if(!Array.isArray(v)||!v.every(c=>object(c)&&['connection_id','catalogue','digest','tool','name','endpoint'].every(k=>typeof c[k]==='string')&&Number.isSafeInteger(c.version)&&object(c.arguments)&&typeof c.approved==='boolean'))throw invalid();return v as ExternalConsent[]
    },
    async approveConsent(conversation:string,value:ExternalConsent){if(!validId(conversation))throw invalid();await call(conversation+'/consents','POST',undefined,{...value,approved:true})},
    async feedback(signal?:AbortSignal):Promise<FeedbackQueue>{
      const v=await call('feedback','GET',signal)
      if(!object(v)||!object(v.counts)||!Object.values(v.counts).every(n=>Number.isSafeInteger(n)&&Number(n)>=0)||typeof v.next!=='string'||!Array.isArray(v.items)||!v.items.every(i=>object(i)&&validId(i.id)&&validId(i.assignment_id)&&validId(i.student_id)&&typeof i.title==='string'&&['processing','review','publish','published','failed'].includes(String(i.state))&&typeof i.task_state==='string'&&Number.isSafeInteger(i.publication_version)&&typeof i.unread==='boolean'&&Number.isSafeInteger(i.corrections)&&typeof i.can_review==='boolean'))throw invalid()
      return v as FeedbackQueue
    },
    async markRead(submission_id:string,publication_version:number,signal?:AbortSignal){await call('feedback/read','POST',signal,{submission_id,publication_version})},
    async trial(item:Preference,question:string,request_id:string,signal?:AbortSignal){
      if(!item.package)throw invalid()
      const v=await call('skills/trial','POST',signal,{skill_id:item.package.id,version:item.package.version,question,request_id})
      if(!object(v)||!['running','completed','failed','interrupted'].includes(String(v.state))||typeof v.answer!=='string'||v.skill_id!==item.package.id||v.version!==item.package.version)throw invalid()
      return v as {state:string;answer:string;skill_id:string;version:number}
    },
    async overview(signal?:AbortSignal):Promise<Overview>{
      const v=await request('/api/v1/workspace/overview',{method:'GET',signal,success:200,maximum:65536})
      if(!object(v)||typeof v.class_name!=='string'||!['materials','assignments','submissions','outstanding','students'].every(k=>Number.isSafeInteger(v[k]))||!Array.isArray(v.activities)||!v.activities.every(a=>object(a)&&validId(a.id)&&typeof a.title==='string'&&typeof a.deadline==='string'&&Number.isSafeInteger(a.submissions)))throw invalid()
      return v as Overview
    },
    async discover(value:string):Promise<DiscoveredTool[]>{
      const v=await call('services/discover','POST',undefined,{value})
      if(!Array.isArray(v)||!v.every(t=>object(t)&&typeof t.name==='string'&&typeof t.description==='string'))throw invalid()
      return v
    },
    async notes(signal?:AbortSignal):Promise<LearningNote[]>{
      const v=await call('notes','GET',signal)
      if(!Array.isArray(v)||!v.every(t=>object(t)&&['topic','source','evidence'].every(k=>typeof t[k]==='string')))throw invalid()
      if(v.some(t=>t.submission_id!==undefined&&(!validId(t.submission_id)||!Number.isSafeInteger(t.publication_version)||Number(t.publication_version)<1)))throw invalid()
      return v
    },
    async forget(value:string){await call('notes/forget','POST',undefined,{value})},
    async correctNote(n:LearningNote,topic:string,evidence:string){await call('notes/correct','POST',undefined,{original:n.original_topic??n.topic,topic,evidence,version:n.correction_version??0})},
    async profile(signal?: AbortSignal) { return profile(await call('profile','GET',signal)) },
    async save(value: Profile, signal?: AbortSignal) { return profile(await call('profile','PUT',signal,value)) },
    async conversations(signal?: AbortSignal, before?: string): Promise<Conversation[]> {
      const result = await call('history' + cursor(before),'GET',signal)
      if (!Array.isArray(result) || !result.every(row => object(row) && validId(row.id) && typeof row.title === 'string')) throw invalid()
      return result
    },
    async history(id: string, signal?: AbortSignal, before?: string) {
      if (!validId(id)) throw invalid()
      const value = await call(id + '/history' + cursor(before),'GET',signal)
      if (!object(value) || !Array.isArray(value.turns) || !value.turns.every(r => object(r) && validId(r.id) && (r.skills===undefined||r.skills===null||Array.isArray(r.skills)&&r.skills.every(s=>object(s)&&typeof s.id==='string'&&/^[a-f0-9]{32}$/.test(s.id)&&typeof s.name==='string'&&Number.isSafeInteger(s.version)&&Number(s.version)>0)) && typeof r.question === 'string' && typeof r.answer === 'string' && ['completed','generating','failed','partial','cancelled'].includes(String(r.status))) ||
        !Array.isArray(value.files) || !value.files.every(f => object(f) && typeof f.name === 'string')) throw invalid()
      return { turns: value.turns as HistoryTurn[], files: value.files.map(f => f.name as string) }
    },
    async upload(id: string, file: File, signal?: AbortSignal) {
      if (!validId(id) || file.size < 1 || file.size > 4*1024*1024) throw new Error('请选择 4 MB 以内的非空文件。')
      const bytes = new Uint8Array(await file.arrayBuffer())
      let binary = ''
      for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192))
      const result = await call(id+'/files','POST',signal,{name:file.name,data:btoa(binary)})
      if (!object(result) || result.name !== file.name) throw invalid()
    },
  }
}
