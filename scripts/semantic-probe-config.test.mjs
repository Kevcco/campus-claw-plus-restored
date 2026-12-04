import assert from 'node:assert/strict'
import test from 'node:test'
import {parseSemanticProbeConfig} from './semantic-probe-config.mjs'
const lines=['MODEL_SERVICE_EMBEDDING_BASE_URL=https://openrouter.ai/api/v1','MODEL_SERVICE_EMBEDDING_API_KEY='+ 'x'.repeat(32),'MODEL_SERVICE_EMBEDDING_MODEL=qwen/qwen3-embedding-8b','MODEL_SERVICE_BUDGET_CURRENCY=CNY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT=20','MODEL_SERVICE_CHAT_BASE_URL=https://another-chat.invalid/v1','MODEL_SERVICE_CHAT_API_KEY='+ 'y'.repeat(32),'MODEL_SERVICE_CHAT_MODEL=independent-chat-model']
test('DI-SC-24 explicit private-file parser exports only embedding credential with separate chat configuration',()=>{
 assert.deepEqual(parseSemanticProbeConfig(lines.join('\n')),{credential:'x'.repeat(32)})
 assert.deepEqual(parseSemanticProbeConfig('# comment\n'+lines.map(line=>{const n=line.indexOf('=');return line.slice(0,n+1)+'"'+line.slice(n+1)+'"'}).join('\n')),{credential:'x'.repeat(32)})
})
test('DI-SC-23/24 bad URLs/model/budget/missing/duplicate/unknown inputs refuse without echo',()=>{
 for(const value of [lines.slice(1).join('\n'),lines.join('\n')+'\n'+lines[0],lines.join('\n')+'\nUNREGISTERED_FIELD=1',
  lines.join('\n').replace('https://openrouter.ai/api/v1','http://127.0.0.1/api/v1'),lines.join('\n').replace('https://openrouter.ai/api/v1','https://openrouter.ai:444/api/v1'),
  lines.join('\n').replace('https://openrouter.ai/api/v1','https://openrouter.ai/api/v1?redirect=private'),lines.join('\n').replace('qwen/qwen3-embedding-8b','other-model'),
  lines.join('\n').replace('CURRENCY=CNY','CURRENCY=USD'),lines.join('\n').replace('TOTAL_LIMIT=20','TOTAL_LIMIT=0'),lines.join('\n').replace('TOTAL_LIMIT=20','TOTAL_LIMIT=21'),
  lines.join('\n').replace('x'.repeat(32),'bad\tcredential'),lines.join('\n').replace('x'.repeat(32),'${injected}'), 'a'.repeat(65537)]){
  assert.throws(()=>parseSemanticProbeConfig(value),error=>error.message==='Private model configuration unavailable')
 }
})
