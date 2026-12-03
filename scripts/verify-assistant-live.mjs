import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ProjectBudget, projectVolume } from './model-budget-project.mjs'

const projection = 'campusclaw-model-runtime-binding-v1'
const profile = resolve('docs/contracts/assistant-v1/deepseek-flash.profile.json')
const capPerCall = 208896
const sha = raw => createHash('sha256').update(raw).digest('hex')
const casesPath = resolve('backend/internal/teachingskills/testdata/formal-v1.json')
const approvedCasesSha = 'a27e855616c4cbe29751269b463b3a14ea120ad7a3ce5ba9833dc725df37bb86'
const replayCasesPath = resolve('backend/internal/teachingskills/testdata/formal-v2.json')
const replayCasesSha = '0e6a812ebfd07b4cf8cba64cbb79c08393cb088519b7f9ac08c1c7bb89180bda'

export function chatCredential() {
  const path = resolve('output/model-service/.env')
  const info = lstatSync(path)
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= 65536)
  const values = {}
  for (const line of readFileSync(path,'utf8').split(/\r?\n/)) {
    const match = /^(MODEL_SERVICE_CHAT_(?:BASE_URL|API_KEY|MODEL))=(.*)$/.exec(line.trim())
    if (match) {
      assert.ok(!Object.hasOwn(values,match[1]),'Duplicate generation configuration')
      values[match[1]]=match[2].trim().replace(/^(["'])(.*)\1$/,'$2')
    }
  }
  assert.ok(/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(values.MODEL_SERVICE_CHAT_BASE_URL??'') &&
    values.MODEL_SERVICE_CHAT_MODEL==='deepseek-flash' &&
    /^[\x21-\x7e]{16,4096}$/.test(values.MODEL_SERVICE_CHAT_API_KEY??''),'Configured DeepSeek profile unavailable')
  return values.MODEL_SERVICE_CHAT_API_KEY
}

export function preflightAssistantLive(teaching, replay = false) {
  assert.ok(!replay || teaching)
  const stem = replay ? 'teaching-skills-live-v2' : teaching ? 'teaching-skills-live-v1' : 'deepseek-live-v1'
  const claims = resolve('output/assistant-test',stem+'.claim.json')
  const evidence = resolve('output/assistant-test',stem+'.results.json')
  assert.ok(!existsSync(claims) && !existsSync(evidence),'Live authorization was already claimed')
  const corpusPath = replay ? replayCasesPath : casesPath
  const corpusSha = replay ? replayCasesSha : approvedCasesSha
  const cases = teaching ? JSON.parse(readFileSync(corpusPath,'utf8')) : null
  if (teaching) assert.equal(sha(JSON.stringify(cases)),corpusSha,'Formal validation set changed')
  if (replay) {
    assert.ok(existsSync(resolve('output/assistant-test/teaching-skills-live-v1.claim.json')) &&
      existsSync(resolve('output/assistant-test/teaching-skills-live-v1.results.json')), 'First formal run must remain preserved')
    const first = JSON.parse(readFileSync(casesPath,'utf8'))
    assert.equal(sha(JSON.stringify(first)),approvedCasesSha,'First formal corpus changed')
    assert.deepEqual(cases.filter(row=>row.id!=='guide-05-v2'),first.filter(row=>row.id!=='guide-05'))
  }
  const scheduled = teaching ? cases.filter(row=>!row.blocked).length : 2
  const maximumHold = scheduled*capPerCall
  if (teaching) {
    assert.equal(scheduled,13)
    assert.ok(maximumHold+(replay ? 4*capPerCall : 0)<=5000000,'Teaching batch exceeds scope authorization')
  }
  const bytes = readFileSync(profile), pricing = JSON.parse(bytes)
  assert.equal(pricing.model,'deepseek-flash')
  assert.equal(Math.ceil((pricing.max_input*pricing.input_units_per_million+
    pricing.max_output*pricing.output_units_per_million)/1000000),capPerCall)
  return {claims,evidence,cases,corpusPath,corpusSha,scheduled,maximumHold,pricing,profileSha:sha(bytes)}
}

export function validateTeachingUsage(result, pricing) {
  const usageByCase = new Map(result.upstream.map(row => [row.case, row.usage]))
  for (const [index, receipt] of result.case_receipts.entries()) {
    const gateway = usageByCase.get(receipt.case)
    const output = result.outcomes[index].output
    const application = output.Usage ?? output.Reply.usage
    if (receipt.state === 'settled' || application) {
      assert.ok(gateway, 'Known usage missing from the gateway receipt for ' + receipt.case)
    }
    if (!gateway) continue
    const {input_tokens: input, output_tokens: completion, cache_hit_tokens: hit, actual} = gateway
    assert.ok([input, completion, hit, actual].every(Number.isSafeInteger) &&
      input > 0 && input <= pricing.max_input && completion >= 0 && completion <= pricing.max_output &&
      hit >= 0 && hit <= input && actual >= 0, 'Invalid gateway usage for ' + receipt.case)
    const expected = Math.ceil(((input - hit) * pricing.input_units_per_million + hit * pricing.cache_hit_units_per_million +
      completion * pricing.output_units_per_million) / 1000000)
    assert.equal(actual, expected, 'Gateway usage and price do not reconcile for ' + receipt.case)
    if (receipt.state === 'settled') assert.equal(receipt.actual, actual, 'Ledger charge differs for ' + receipt.case)
    if (application) assert.deepEqual(application, {input_tokens: input, output_tokens: completion})
  }
}

export function verifyAssistantLive({ name, data, go, goImage, dsn, docker, teaching, replay = false }) {
  const {claims,evidence,cases,corpusPath,corpusSha,scheduled,maximumHold,pricing,profileSha} = preflightAssistantLive(teaching,replay)
  const batch = teaching ? randomBytes(16).toString('hex') : null
  const budget = new ProjectBudget(), binding = budget.projectBinding()
  const bound = Object.fromEntries(['version','application','scope','volume','nonce','identity','currency','limit_units'].map(k=>[k,binding[k]]))
  const projectionRecord = JSON.parse(docker(['volume','inspect',projection]))[0]
  assert.ok(projectionRecord.Name===projection && projectionRecord.Driver==='local' &&
    projectionRecord.Labels?.['campus.gateway.binding-sha256']===sha(JSON.stringify(bound)),'Current wallet projection unavailable')
  const before = budget.status()
  assert.ok(!before.breached && before.limit_units===20000000 && before.available>=maximumHold,'Insufficient authorized generation budget')
  const key = chatCredential(), token = randomBytes(32).toString('hex')
  const image = name+':gateway', gateway = name+'-model', egress = name+'-egress', runner=name+'-https'
  const context = execFileSync(process.execPath,['scripts/prepare-assistant-gateway.mjs'],{encoding:'utf8'}).trim()
  const bind=(source,dest)=>'type=bind,source='+source+',target='+dest+',readonly'
  const runtime = {
    MODEL_GATEWAY_TOKEN:token,
    MODEL_SERVICE_EMBEDDING_BASE_URL:'https://openrouter.ai/api/v1',
    MODEL_SERVICE_EMBEDDING_MODEL:'qwen/qwen3-embedding-8b',
    MODEL_SERVICE_EMBEDDING_API_KEY:randomBytes(32).toString('hex'),
    MODEL_SERVICE_BUDGET_CURRENCY:'CNY',
    MODEL_SERVICE_BUDGET_TOTAL_LIMIT:'20',
    MODEL_BUDGET_EXPECTED_IDENTITY:binding.identity,
    GENERATION_API_KEY:key,
    GENERATION_APPROVED_PROFILE_SHA256:profileSha,
  }
  const fixture = teaching ? 'teaching-skills-live-fixture.py' : 'assistant-live-fixture.py'
  if (teaching) runtime.TEACHING_VALIDATION_BATCH = batch
  let localImage=false, outNetwork=false, gatewayCreated=false, claimed=false
  function removeContainer(owned, volumes=false) {
    const found=docker(['ps','-a','--filter','name=^/'+owned+'$','--format','{{.Names}}'])
    if (!found) return
    assert.equal(found,owned)
    assert.equal(docker(['inspect','--format','{{index .Config.Labels "campus.assistant.test"}}',owned]),name)
    docker(['rm','--force',...(volumes?['--volumes']:[]),owned])
  }
  try {
    docker(['build','--pull=false','--tag',image,context],180000)
    localImage=true
    const occupied = new Set(docker(['network','ls','-q']).split(/\r?\n/).filter(Boolean))
    const networks = JSON.parse(docker(['network','inspect',...occupied]))
    const address = ip => ip.split('.').reduce((n,part)=>n*256+Number(part),0)
    const ranges = networks.flatMap(net=>net.IPAM.Config??[]).map(x=>x.Subnet)
      .filter(x=>typeof x==='string' && /^\d+\.\d+\.\d+\.\d+\/\d+$/.test(x))
      .map(subnet=>{const [ip,prefix]=subnet.split('/'); const size=2**(32-Number(prefix)); return [address(ip),size]})
    const available = Array.from({length:256},(_,index)=>'10.244.'+index+'.0')
      .find(ip=>ranges.every(([base,size])=>address(ip)+16<=base || address(ip)>=base+size))
    assert.ok(available,'No available isolated Docker egress network')
    docker(['network','create','--subnet',available+'/28','--label','campus.assistant.test='+name,egress])
    outNetwork=true
    docker(['create','--name',gateway,'--network',name,'--network-alias','model-gateway',
      '--label','campus.assistant.test='+name,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
      '--memory','128m','--memory-swap','128m','--pids-limit','32','--cpus','1','--user','65532:65532',
      ...Object.keys(runtime).flatMap(k=>['--env',k]),
      '--mount','type=volume,source='+projectVolume+',target=/ledger,volume-nocopy',
      '--mount','type=volume,source='+projection+',target=/run/model-budget,readonly,volume-nocopy',
      '--mount',bind(profile,'/run/generation/profile.json'),
      '--mount',bind(resolve('scripts',fixture),'/input/'+fixture),
      ...(teaching?['--mount',bind(corpusPath,'/input/teaching-cases.json')]:[]),
      '--entrypoint','python',image,'-I','-B','/input/'+fixture],30000,{...process.env,...runtime})
    gatewayCreated=true
    docker(['network','connect',egress,gateway])
    docker(['start',gateway])
    docker(['exec',gateway,'sh','-ec','for i in 1 2 3 4 5; do python -I -B /app/generation_main.py --probe && exit 0; sleep 1; done; exit 1'])
    docker(['exec',gateway,'python','-B','-c',
      'import sys,time; sys.path.insert(0,"/app"); from generation_main import generation_config; from generation import Provider; import os; conn=Provider(*generation_config(os.environ)).open(time.monotonic()+8); conn.abort(); conn.close()'])
    assert.deepEqual(budget.status(),before)
    const claim= openSync(claims,'wx',0o600)
    try {
      writeFileSync(claim,JSON.stringify({model:pricing.model,cases:teaching?cases.map(row=>row.id):['complete','cancel'],
        maximum_calls:scheduled, maximum_held_micro_cny:maximumHold, profile_sha256:profileSha,
        ...(teaching?{corpus_sha256:corpusSha,batch}:{}),claimed_at:new Date().toISOString()})+'\n')
      fsyncSync(claim)
    } finally {closeSync(claim)}
    claimed=true
    const goInput={MODEL_GATEWAY_URL:'http://model-gateway:8093',MODEL_GATEWAY_TOKEN:token,
      ...(teaching?{TEACHING_VALIDATION_BATCH:batch}:{ASSISTANT_TEST_DSN:dsn,ASSISTANT_TEST_MODE:'deepseek-live'})}
    if (replay) goInput.TEACHING_VALIDATION_CORPUS_VERSION = 'v2'
    const target=teaching?['./internal/teachingskills','-run','^TestFormalDeepSeek$','-timeout','14m']:
      ['./internal/httpserver','-run','^TestAssistantIsolatedHTTPSMySQL$']
    const run=spawnSync('docker',['run',...go,'--name',runner,'--network',name,
      '--label','campus.assistant.test='+name,...Object.keys(goInput).flatMap(k=>['-e',k]),
      '--mount',bind(data,'/fixtures'),goImage,'go','test','-count=1','-v',...target],
      {encoding:'utf8',timeout:teaching?850000:145000,env:{...process.env,...goInput},windowsHide:true})
    removeContainer(runner)
    if (teaching) {
      const attempts = cases.map(row=>sha(batch+':'+row.id).slice(0,32))
      const receipt = budget.tool('attempts',{identity:binding.identity,attempt_ids:attempts})
      const wallet = attempts.map(id=>receipt.attempts[id])
      const lines = (run.stdout??'').split(/\r?\n/)
      const prefix = 'teaching-validation '
      const outcomes = lines.filter(line=>line.startsWith(prefix)).map(line=>JSON.parse(line.slice(prefix.length)))
      const upstream = docker(['logs',gateway]).split(/\r?\n/).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line))
        .filter(event=>event.event==='teaching_validation_closed')
      const result = {date:new Date().toISOString(),model:pricing.model,corpus_sha256:corpusSha,
        profile_sha256:profileSha,maximum_held_micro_cny:maximumHold,authorized_batch_cap_micro_cny:5000000,
        wallet_before:before,wallet_after:receipt.state,case_receipts:cases.map((row,index)=>({
          case:row.id,state:wallet[index]?.state??'absent',reserved:wallet[index]?.reserved??0,actual:wallet[index]?.actual??null
        })),outcomes,upstream,test_exit:run.status}
      writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
      assert.deepEqual(outcomes.map(row=>row.case),cases.map(row=>row.id),'Incomplete formal validation')
      assert.deepEqual(upstream.map(row=>row.case),cases.filter(row=>!row.blocked).map(row=>row.id))
      validateTeachingUsage(result, pricing)
      assert.deepEqual(result.case_receipts.map(row=>row.state),cases.map(row=>row.blocked?'absent':'settled'))
      assert.equal(receipt.state.breached, false)
      assert.equal(receipt.state.held,before.held)
      assert.equal(receipt.state.charged-before.charged,wallet.reduce((sum,row)=>sum+(row?.actual??0),0))
      assert.equal(receipt.state.available, before.available - (receipt.state.charged - before.charged))
      assert.equal(run.status,0,'Formal validation failed. See the retained local report.')
      assert.ok(outcomes.every(row => row.passed === true), 'Formal validation contains a failed verdict')
      console.log(`07B DeepSeek validation passed ${cases.length}/${cases.length}`)
      return
    }
    docker(['exec',name,'install','-m','600','/input/backup-client.cnf','/run/mysql-tls/assistant-live.cnf'])
    const attemptIDs = docker(['exec',name,'mysql','--defaults-extra-file=/run/mysql-tls/assistant-live.cnf','--batch','--skip-column-names',
      '-e','SELECT attempt_id FROM idf_test_0.assistant_turns ORDER BY id']).split(/\r?\n/).filter(s=>/^[a-f0-9]{32}$/.test(s))
    assert.ok(attemptIDs.length<=2,'Unexpected database turn count')
    const receipt=attemptIDs.length?budget.tool('attempts',{identity:binding.identity,attempt_ids:attemptIDs}):{attempts:{},state:budget.status()}
    const wallet=attemptIDs.map(id=>receipt.attempts[id])
    const outcomes=(run.stdout??'').split(/\r?\n/).filter(l=>l.startsWith('assistant-live ')).map(l=>JSON.parse(l.slice(15)))
    const upstream=docker(['logs',gateway]).split(/\r?\n/).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line))
      .filter(event=>event.event==='assistant_validation_closed')
    const result={profile_sha256:profileSha,wallet_before:before,wallet_after:receipt.state,
      wallet,outcomes,upstream,test_exit:run.status}
    writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
    assert.equal(run.status,0,(run.stdout??'').split(/\r?\n/).filter(line=>line.includes('outcome')||line.includes('expected')||line.includes('tokens')).join('\n'))
    assert.deepEqual(outcomes.map(row=>row.status),['completed','cancelled'])
    assert.deepEqual(wallet.map(row=>row.state),['settled','unknown'])
    assert.equal(wallet[1].reserved,capPerCall)
    assert.equal(wallet[1].actual,null)
    assert.equal(receipt.state.charged-before.charged,wallet[0].actual)
    assert.equal(receipt.state.held-before.held,capPerCall)
    assert.equal(receipt.state.available,before.available-wallet[0].actual-capPerCall)
    assert.deepEqual(upstream.map(row=>row.case),['complete','cancel'])
    assert.ok(upstream.every(row=>row.upstream_opened&&row.upstream_closed&&row.token_frames>0))
    console.log(JSON.stringify(result))
  } finally {
    removeContainer(runner)
    if (gatewayCreated) removeContainer(gateway)
    if (outNetwork) {
      assert.equal(docker(['network','inspect','--format','{{index .Labels "campus.assistant.test"}}',egress]),name)
      docker(['network','rm',egress])
    }
    if (localImage) docker(['image','rm',image])
    if (!claimed) assert.deepEqual(budget.status(),before)
  }
}
