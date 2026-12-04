import {readBeforePublicAudit} from './public-audit-history.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const sha=b=>createHash('sha256').update(b).digest('hex')
const documentHistory=JSON.parse(readFileSync('docs/contracts/semantic-v1/document-wait-history-v1.json')).inputs
const responseHistory=JSON.parse(readFileSync('docs/contracts/semantic-v1/response-write-history-v1.json')).inputs
const refusalHistory=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-history-v1.json')).inputs
const reuseHistory=JSON.parse(readFileSync('docs/contracts/semantic-v1/complete-reuse-history-v1.json')).inputs
const paths=['compose.yaml','deploy/service-batches.json','model-service/google_embeddings.py','model-service/transport_pool.py',...[...documentHistory,...responseHistory,...refusalHistory,...reuseHistory].map(x=>x.path)]
export function readPreDNSApplication(path){
 if(!paths.includes(path))return readBeforePublicAudit(path)
 const old=JSON.parse(readFileSync('docs/contracts/semantic-v1/formal-runtime-v1.json')).app_sources.find(x=>x.path===path)
 const current=JSON.parse(readFileSync('docs/contracts/semantic-v1/formal-runtime-v9.json')).app_sources.find(x=>x.path===path)
 assert.ok(old&&current);assert.equal(sha(readBeforePublicAudit(path)),current.sha256,'Exact current DNS candidate must be checked before historical test projection')
 const prior=[...documentHistory,...responseHistory,...refusalHistory,...reuseHistory].find(x=>x.path===path);const bytes=readFileSync(prior?prior.snapshot:'reports/changes/04E/semantic-dns-preparation/before-'+path.split('/').at(-1));assert.equal(sha(bytes),old.sha256,'Historical application source must be byte exact')
 return bytes
}
