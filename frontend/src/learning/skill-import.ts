import { Unzip, UnzipInflate } from 'fflate'
import { parseDocument } from 'yaml'
import type { Preference } from './workspace.ts'
import { newSkillPackage } from './workspace.ts'

const maxFile = 2 * 1024 * 1024
const maxBody = 12000
const decode = new TextDecoder('utf-8', { fatal: true })
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function skill(name: unknown, content: unknown): Preference {
  if (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 60 ||
      typeof content !== 'string' || !content.trim() || [...content.trim()].length > maxBody) {
    throw new Error('技能需要 1–60 字的名称和 1–12000 字的说明。')
  }
  return { name: name.trim(), value: content.trim(), enabled: false }
}
function markdown(filename: string, raw: string): Preference {
  let metadataPack:ReturnType<typeof packageMetadata>|undefined
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  let name = filename.split('/').at(-1)?.replace(/\.(md|txt)$/i, '') ?? '导入的技能'
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 4)
    if (end < 0) throw new Error('SKILL.md 的 YAML 信息缺少结束分隔线。')
    const doc = parseDocument(text.slice(4, end), { uniqueKeys: true, stringKeys: true })
    if (doc.errors.length) throw new Error('技能头部的 YAML 格式有误。')
    const metadata: unknown = doc.toJS({ maxAliasCount: 20 })
    if (!object(metadata)) throw new Error('技能头部应包含 name 和 description 等字段。')
    if(['description','example','output','resources','required_tools'].some(k=>metadata[k]!==undefined))metadataPack=packageMetadata(metadata)
    if (metadata.name !== undefined) {
      if (typeof metadata.name !== 'string') throw new Error('技能名称必须是文字。')
      name = metadata.name
    }
    text = text.slice(end + 4).trim()
    if (typeof metadata.description === 'string' && metadata.description.trim()) {
      text = metadata.description.trim() + '\n\n' + text
    }
  } else {
    const heading = /^#\s+(.+)$/m.exec(text)
    if (heading) name = heading[1]
  }
  const result=skill(name, text)
  if(metadataPack)result.package=metadataPack
  return result
}
function packageMetadata(value:Record<string,unknown>) {
 const pack=newSkillPackage()
 for(const [key,max] of [['description',320],['example',1000],['output',1000]] as const){
  if(value[key]!==undefined){if(typeof value[key]!=='string'||[...value[key]].length>max)throw new Error('技能用途、示例或输出要求过长。');pack[key]=value[key]}
 }
 if(value.required_tools!==undefined){
  if(!Array.isArray(value.required_tools)||value.required_tools.length>16||value.required_tools.some(x=>typeof x!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(x))||new Set(value.required_tools).size!==value.required_tools.length)throw new Error('工具依赖名称无效。')
  pack.required_tools=value.required_tools as string[]
 }
 if(value.resources!==undefined){
  if(!Array.isArray(value.resources)||value.resources.length>32)throw new Error('参考资料最多 32 份。')
  let total=0;const paths=new Set<string>()
  for(const row of value.resources){
   if(!object(row)||typeof row.path!=='string'||!row.path||row.path.length>240||row.path.startsWith('/')||/[\\:\0]/.test(row.path)||row.path.split('/').some(x=>!x||x==='.'||x==='..')||!/[.](md|txt|json|csv)$/i.test(row.path)||paths.has(row.path)||typeof row.text!=='string')throw new Error('参考资料路径或内容无效。')
   const size=new TextEncoder().encode(row.text).length;total+=size;if(size>65536||total>262144)throw new Error('参考资料内容过大。')
   paths.add(row.path);pack.resources.push({path:row.path,text:row.text})
  }
 }
 return pack
}
function jsonSkills(text: string): Preference[] {
  const data: unknown = JSON.parse(text)
  const list = Array.isArray(data) ? data : object(data) && Array.isArray(data.skills) ? data.skills : [data]
  if (list.length < 1 || list.length > 16) throw new Error('每次可导入 1–16 个技能。')
  return list.map(row => {
    if (!object(row)) throw new Error('JSON 技能必须包含 name 和 instructions、content 或 value。')
    const item=skill(row.name, row.instructions ?? row.content ?? row.value)
    const metadata=object(row.package)?row.package:row
    if(['description','example','output','resources','required_tools'].some(k=>metadata[k]!==undefined))item.package=packageMetadata(metadata)
    return item
  })
}
function zipSkills(bytes: Uint8Array, skipped:string[]): Preference[] {
  // Central directory carries Unix link types not exposed by the streaming decoder.
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let end=bytes.length-22
  while(end>=Math.max(0,bytes.length-65557)&&view.getUint32(end,true)!==0x06054b50)end--
  if(end<0||end<bytes.length-65557)throw new Error('ZIP 文件目录损坏。')
  const count=view.getUint16(end+10,true);let pos=view.getUint32(end+16,true)
  if(count>128||count===65535)throw new Error('压缩包文件过多。')
  for(let i=0;i<count;i++){
    if(pos+46>bytes.length||view.getUint32(pos,true)!==0x02014b50)throw new Error('ZIP 文件目录损坏。')
    if(((view.getUint32(pos+38,true)>>>16)&0xf000)===0xa000)throw new Error('不支持压缩包中的符号链接。')
    pos+=46+view.getUint16(pos+28,true)+view.getUint16(pos+30,true)+view.getUint16(pos+32,true)
  }
  const result: Preference[] = []
  const bodies=new Map<string,string>()
  const names = new Set<string>()
  let entries = 0
  let total = 0
  let pending = 0
  const unzip = new Unzip(file => {
    if (++entries > 128) throw new Error('压缩包文件过多，请只保留需要的技能目录。')
    if (file.name.startsWith('/') || /[\\:\0]/.test(file.name) || file.name.split('/').some(p=>p==='..'||p==='.') || names.has(file.name)) {
      throw new Error('压缩包包含不合法或重复的技能路径。')
    }
    names.add(file.name)
    if(file.name.endsWith('/'))return
    if(/\.(zip|gz|tar|7z|rar)$/i.test(file.name))throw new Error('不支持嵌套压缩包。')
    if(!/\.(md|txt|json|csv)$/i.test(file.name)){skipped.push(file.name);return}
    if ((file.originalSize ?? 0) > 64 * 1024) throw new Error('压缩包中的文件过大。')
    if (file.compression !== 0 && file.compression !== 8) throw new Error('请使用标准 ZIP 压缩格式。')
    const chunks: Uint8Array[] = []
    let size = 0
    pending++
    file.ondata = (error, chunk, final) => {
      if (error) throw new Error('ZIP 文件损坏，无法读取技能。')
      size += chunk.length
      total += chunk.length
      if (size > 64 * 1024 || total > 256 * 1024) {
        file.terminate()
        throw new Error('技能解压后过大，请减少内容。')
      }
      chunks.push(chunk)
      if (final) {
        const output = new Uint8Array(size)
        let offset = 0
        for (const part of chunks) { output.set(part, offset); offset += part.length }
        bodies.set(file.name,decode.decode(output))
        pending--
      }
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  for (let offset = 0; offset < bytes.length; offset += 1024) {
    unzip.push(bytes.subarray(offset, offset + 1024), offset + 1024 >= bytes.length)
  }
  const roots=[...bodies.keys()].filter(name=>/(^|\/)SKILL\.md$/i.test(name))
  if(!roots.length||roots.length>16||pending)throw new Error('压缩包需要包含 1–16 个完整的 SKILL.md 文件。')
  for(const name of roots){
    const item=markdown(name,bodies.get(name)!);const prefix=name.slice(0,name.lastIndexOf('/')+1)
    const resources=[...bodies].filter(([key])=>key!==name&&key.startsWith(prefix)&&!roots.includes(key)&&!roots.some(other=>other!==name&&other.slice(0,other.lastIndexOf('/')+1).length>prefix.length&&key.startsWith(other.slice(0,other.lastIndexOf('/')+1))))
    if(resources.length>32)throw new Error('每个技能最多包含 32 份参考资料。')
    item.package={...(item.package??newSkillPackage()),resources:resources.map(([key,text])=>({path:key.slice(prefix.length),text}))};result.push(item)
  }
  return result
}
export async function importSkillPreview(file: File): Promise<{skills:Preference[];skipped:string[]}> {
  if (!file.size || file.size > maxFile) throw new Error('请选择 2 MB 以内的非空技能文件。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let skills: Preference[]
  const skipped:string[]=[]
  if (/\.zip$/i.test(file.name)) skills = zipSkills(bytes,skipped)
  else if (/\.json$/i.test(file.name)) skills = jsonSkills(decode.decode(bytes))
  else if (/\.(md|txt)$/i.test(file.name)) skills = [markdown(file.name, decode.decode(bytes))]
  else throw new Error('支持 SKILL.md、Markdown、TXT、JSON 和 ZIP。')
  if (new Set(skills.map(item => item.name)).size !== skills.length) throw new Error('文件中存在同名技能，请改名后再导入。')
  return {skills,skipped}
}
export async function importSkills(file:File):Promise<Preference[]>{return (await importSkillPreview(file)).skills}
export function validateSkillImport(existing: Preference[], incoming: Preference[]) {
  if (!incoming.length || existing.length + incoming.length > 16) throw new Error('技能库最多保存 16 个技能。')
  const names = new Set(existing.map(item => item.name))
  for (const item of incoming) {
    skill(item.name, item.value)
    if (names.has(item.name)) throw new Error('名称重复，请修改待导入技能的名称。')
    names.add(item.name)
  }
}
