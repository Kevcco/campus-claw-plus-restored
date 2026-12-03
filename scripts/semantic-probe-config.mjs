const required=['MODEL_SERVICE_EMBEDDING_BASE_URL','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_SERVICE_EMBEDDING_MODEL','MODEL_SERVICE_BUDGET_CURRENCY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT']
const chat=['MODEL_SERVICE_CHAT_BASE_URL','MODEL_SERVICE_CHAT_API_KEY','MODEL_SERVICE_CHAT_MODEL']
export function parseSemanticProbeConfig(text) {
 const fail=()=>{throw Error('Private model configuration unavailable')}
 if(typeof text!=='string' || Buffer.byteLength(text)>65536)fail()
 const values=new Map(),seen=new Set()
 for(let line of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
  line=line.trim();if(!line || line.startsWith('#'))continue
  const match=/^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
  if(!match || ![...required,...chat].includes(match[1]) || seen.has(match[1]))fail()
  const name=match[1];seen.add(name)
  if(chat.includes(name))continue
  let value=match[2].trim()
  if(value.startsWith('"') || value.startsWith("'")){
   if(value.at(-1)!==value[0])fail();value=value.slice(1,-1)
  }
  if(!value || /[\x00-\x1f\x7f]/.test(value) || value.includes('${'))fail()
  values.set(name,value)
 }
 if(required.some(key=>!values.has(key)))fail()
 if(values.get(required[0]).replace(/\/$/,'')!=='https://openrouter.ai/api/v1' || values.get(required[2])!=='qwen/qwen3-embedding-8b' || values.get(required[3])!=='CNY' || !/^20(?:\.0+)?$/.test(values.get(required[4])))fail()
 const credential=values.get(required[1])
 if(!/^[\x21-\x7e]{16,4096}$/.test(credential))fail()
 return {credential}
}
