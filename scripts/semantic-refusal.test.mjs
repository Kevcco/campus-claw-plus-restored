import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadSemanticContracts,canonicalJSON,sha,policyManifestSemantics} from './semantic-contract.mjs'
const contracts=await loadSemanticContracts(),policy=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-policy-v1.json'))
test('DI-SC-21 retrieval policy identity is canonical and cannot silently change the embedding profile',()=>{
 assert.equal(canonicalJSON(policy.identity),policy.identity_canonical);assert.equal(sha(policy.identity_canonical),policy.policy_id)
 const base=JSON.parse(readFileSync('docs/contracts/semantic-v1/profile-v1.json'));assert.equal(policy.identity.base_profile_id,base.profile_sha256)
 assert.deepEqual(base.identity.no_answer,{cosine:.65,top1_minus_top10:.08});assert.equal(policy.identity.number_evidence.passages,10)
})
test('DI-SC-23 exact policy manifest dual paths reject legacy, wrong policy and open fields while legacy rejects new shape',()=>{
 const old={class_id:'1',profile_id:policy.identity.base_profile_id,source_epoch:'0',sources:[]},current={...old,retrieval_policy_id:policy.policy_id}
 for(const v of [contracts.public.direct.Manifest,contracts.public.via.Manifest]){assert.equal(v(old),true);assert.equal(v(current),false)}
 for(const v of [contracts.policy.direct.Manifest,contracts.policy.via.Manifest]){
  assert.equal(v(current),true,JSON.stringify(v.errors));assert.equal(v(old),false)
  assert.equal(v({...current,retrieval_policy_id:'a'.repeat(64)}),false)
  assert.equal(v({...current,role:'teacher'}),false)
 }
 assert.notEqual(policyManifestSemantics(current),sha(canonicalJSON(old)))
 assert.throws(()=>policyManifestSemantics({...current,retrieval_policy_id:'a'.repeat(64)}))
})
