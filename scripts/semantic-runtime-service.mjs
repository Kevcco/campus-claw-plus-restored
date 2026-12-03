import assert from 'node:assert/strict'
import {prepareDefaultGatewayContext} from './model-gateway-context.mjs'
import {semanticKeys} from './contracts/semantic-runtime.mjs'
export function validateSemanticService(compose,declared){
 const service=compose.services['model-gateway'],context=prepareDefaultGatewayContext({checkOnly:true})
 assert.deepEqual(service.build,{context:context.relative})
 assert.equal(declared.get('model-gateway').build.context,context.relative)
 assert.equal(declared.get('model-gateway').build.dockerfile,context.relative+'/Dockerfile')
 assert.deepEqual(declared.get('model-gateway').changes,['04E'])
 assert.deepEqual(declared.get('model-gateway').config_keys,semanticKeys.filter(k=>k!=='MODEL_GATEWAY_URL'))
 assert.deepEqual(service.env_file,['${IDENTITY_STATE_DIR:?Provide IDENTITY_STATE_DIR}/model-gateway.env'])
 assert.deepEqual(compose.services.backend.env_file,['${IDENTITY_STATE_DIR:?Provide IDENTITY_STATE_DIR}/backend.env','${IDENTITY_STATE_DIR:?Provide IDENTITY_STATE_DIR}/model-backend.env'])
 assert.deepEqual(service.networks,['semantic_model','semantic_egress'])
 assert.deepEqual(compose.networks.semantic_model,{internal:true});assert.deepEqual(compose.networks.semantic_egress,{driver:'bridge'})
 for(const[name,item]of Object.entries(compose.services)){
  const nets=Array.isArray(item.networks)?item.networks:Object.keys(item.networks)
  if(!['backend','model-gateway'].includes(name))assert.ok(!nets.includes('semantic_model'))
  if(name!=='model-gateway')assert.ok(!nets.includes('semantic_egress'))
 }
 for(const key of ['ports','expose','environment','command','entrypoint','depends_on'])assert.equal(service[key],undefined,'Gateway may not obtain extra inputs or dependencies')
 assert.equal(service.read_only,true);assert.equal(service.user,'65532:65532');assert.equal(service.mem_limit,'128m');assert.equal(service.memswap_limit,'128m');assert.equal(service.cpus,1);assert.equal(service.pids_limit,32)
 assert.deepEqual(service.cap_drop,['ALL']);assert.deepEqual(service.security_opt,['no-new-privileges:true']);assert.deepEqual(service.tmpfs,['/tmp:rw,noexec,nosuid,size=16m']);assert.equal(service.stop_grace_period,'15s')
 assert.deepEqual(service.volumes,[{type:'volume',source:'model-budget',target:'/ledger',volume:{nocopy:true}},{type:'volume',source:'model-binding',target:'/run/model-budget',read_only:true,volume:{nocopy:true}}])
 assert.deepEqual(compose.volumes['model-budget'],{external:true,name:'campusclaw-model-budget-v1'});assert.deepEqual(compose.volumes['model-binding'],{external:true,name:'campusclaw-model-runtime-binding-v1'})
 assert.deepEqual(service.healthcheck,{test:['CMD','python','-I','-B','/app/gateway_main.py','--probe'],interval:'2s',timeout:'1s',retries:15,start_period:'2s'})
 const dependencies=compose.services.backend.depends_on??{}
 assert.ok(!(Array.isArray(dependencies)?dependencies:Object.keys(dependencies)).includes('model-gateway'),'Old reads/health must not depend on model readiness')
}
