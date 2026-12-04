import test from 'node:test'
import assert from 'node:assert/strict'
import {parseEvidenceReview,parseGradingReliability} from '../src/learning/reliability.ts'
import {workspaceClient} from '../src/learning/workspace.ts'
const evidence=()=>({answer_sha256:'a'.repeat(64),source_sha256:null,cited_labels:[],unknown_labels:[],unavailable_labels:[],uncited:false,semantic_verified:false})
test('AR-02 checks cannot masquerade as semantic proof or accept malformed references',()=>{
 assert.equal(parseEvidenceReview(evidence()).semantic_verified,false)
 for(const bad of [{...evidence(),semantic_verified:true},{...evidence(),cited_labels:['资料1','资料1']},{...evidence(),unknown_labels:['external']},{...evidence(),source_sha256:''}])assert.throws(()=>parseEvidenceReview(bad))
})
test('AR-02 readonly request carries no owner override and rejects malformed IDs before I/O',async()=>{
 const calls=[];const client=workspaceClient(async(...args)=>{calls.push(args);return evidence()})
 await client.evidenceReview('1','2');assert.equal(calls[0][0],'/api/v1/learning-workspace/1/2/evidence-review');assert.equal(calls[0][1].method,'GET');assert.equal(calls[0][1].body,undefined)
 await assert.rejects(()=>client.evidenceReview('../other','2'));assert.equal(calls.length,1)
})
test('GR-02 unpublished is distinct from published zero; reject invalid or excess scores',()=>{
 const good={submission_id:'1',submission_version:1,publication_version:2,ai_available:true,warnings:[],items:[{criterion_id:'3',ai_score:0,published_score:50,max_score:100}]}
 assert.equal(parseGradingReliability(good).items[0].published_score,50)
 for(const score of [null,0])assert.equal(parseGradingReliability({...good,items:[{...good.items[0],published_score:score}]}).items[0].published_score,score)
 for(const bad of [{...good,publication_version:-1},{...good,items:[{...good.items[0],ai_score:101}]},{...good,items:[{...good.items[0],published_score:-1}]},{...good,approved:true}])assert.throws(()=>parseGradingReliability(bad))
})
