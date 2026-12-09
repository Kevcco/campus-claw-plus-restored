import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { preflightAssistantLive, verifyAssistantLive } from './verify-assistant-live.mjs'
import { verificationSubnets } from './verification-subnets.mjs'

const replay = process.argv[2] === '--teaching-skills-live-v2'
const teaching = replay || process.argv[2] === '--teaching-skills-live'
const live = process.argv[2] === '--deepseek-live' || teaching
const learning = process.argv[2] === '--learning-skills'
const policies=process.argv[2] === '--session-policies'
const review = process.argv[2] === '--grade-review' || learning || policies
const grading = process.argv[2] === '--assignment-grading' || review
const tools = process.argv[2] === '--classroom-tools'
assert.equal(process.argv.length, live || grading || tools ? 3 : 2)
if (live) preflightAssistantLive(teaching,replay)
const name = 'campus-assistant-test-' + randomBytes(6).toString('hex')
const image = name + ':mysql'
const { goImage } = JSON.parse(readFileSync('scripts/toolchain.json'))
const data = resolve('output/assistant-test',name)
mkdirSync(data,{recursive:true})
const privateValues = []
let network = false, mysql = false, built = false
function docker(args, timeout = 120000, env = process.env) {
  const result = spawnSync('docker', args, { timeout, env, encoding: 'utf8', windowsHide: true })
  let diagnostic = [result.stderr, result.stdout, result.error?.message].filter(Boolean).join('\n')
  for (const value of privateValues) diagnostic = diagnostic.replaceAll(value,'[private]')
  assert.equal(result.status, 0, diagnostic)
  return result.stdout.trim()
}

function verifyClassroomTools(go, dsn) {
  const toolImage = name + ':classroom-mcp'
  const service = name + '-mcp'
  const toolNetwork = name + '-tools'
  const label = 'campus.assistant.test=' + name
  const key = randomBytes(32).toString('hex')
  privateValues.push(key)
  let builtTool = false, createdNetwork = false, createdTool = false
  try {
    docker(['build','--pull=false','-f','backend/Dockerfile.mcp','--tag',toolImage,'backend'],180000)
    builtTool = true
    const invalid = spawnSync('docker',['run','--rm','--network','none',toolImage],{encoding:'utf8',timeout:15000,windowsHide:true})
    assert.equal(invalid.status,2)
    const ids = docker(['network','ls','-q']).split(/\s+/).filter(Boolean)
    const inventory = docker(['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids])
    const [subnet] = verificationSubnets([...inventory.matchAll(/\d+\.\d+\.\d+\.\d+\/\d+/g)].map(m=>m[0]),1)
    docker(['network','create','--internal','--label',label,'--subnet',subnet,toolNetwork])
    createdNetwork = true
    const expectedAddress = subnet.replace('.0/24','.2')
    docker(['run','--detach','--name',service,'--label',label,'--network',toolNetwork,'--network-alias','mcp','--ip',expectedAddress,
      '--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','-e','MCP_TOKEN',toolImage],30000,{...process.env,MCP_TOKEN:key})
    createdTool = true
    let healthy = false
    for (let i=0;i<5&&!healthy;i++) {
      const check = spawnSync('docker',['exec',service,'/mcp','--healthcheck'],{timeout:5000,windowsHide:true})
      healthy = check.status===0
      if (!healthy) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,300)
    }
    assert.ok(healthy,'Isolated classroom service did not become healthy')
    assert.equal(docker(['port',service]),'')
    const ip = docker(['inspect','--format','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}',service])
    assert.equal(ip,expectedAddress)
    const env = {...process.env, MCP_TEST_TARGET:'http://mcp:8090',MCP_TEST_TOKEN:key,MCP_TEST_IP:ip,ASSISTANT_TEST_DSN:dsn}
    const args = [...go,'--network',name,'--network',toolNetwork,'-e','ASSISTANT_TEST_DSN','-e','MCP_TEST_TARGET',
      '-e','MCP_TEST_TOKEN','-e','MCP_TEST_IP','--mount','type=bind,source='+data+',target=/fixtures,readonly']
    const result = docker(['run',...args,goImage,'go','test','-v','-count=1','./internal/classroommcp','./internal/httpserver',
      '-run','^(TestToolProtocol|TestPinnedClient|TestClassroomToolsIsolatedHTTPSMySQL)$'],180000,env)
    for (const test of ['TestToolProtocol','TestPinnedClient','TestClassroomToolsIsolatedHTTPSMySQL']) {
      assert.ok(result.includes('--- PASS: '+test))
    }
    console.log(result)
    docker(['stop','--time','4',service])
    assert.equal(docker(['inspect','--format','{{.State.ExitCode}}',service]),'0')
    const stopped = docker(['run',...args,'-e','MCP_EXPECT_OFFLINE=1',goImage,'go','test','-v','-count=1',
      './internal/classroommcp','-run','^TestStoppedToolService$'],60000,env)
    assert.ok(stopped.includes('--- PASS: TestStoppedToolService'))
    console.log('The independent service stopped cleanly and its bound client refused further calls')
  } finally {
    if (createdTool) {
      assert.equal(docker(['inspect','--format','{{index .Config.Labels "campus.assistant.test"}}',service]),name)
      docker(['rm','--force','--volumes',service])
    }
    if (createdNetwork) {
      assert.equal(docker(['network','inspect','--format','{{index .Labels "campus.assistant.test"}}',toolNetwork]),name)
      docker(['network','rm',toolNetwork])
    }
    if (builtTool) docker(['image','rm',toolImage])
  }
}
try {
  docker(['build', '--pull=false', '--tag', image, 'deploy/identity/mysql'], 180000)
  built = true
  const backend = resolve('backend')
  const go = ['--rm','-e','GOTOOLCHAIN=local','-v',backend+':/src:ro',
    '-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src']
  docker(['run',...go,'--network','none','--mount','type=bind,source='+data+',target=/fixtures',
    goImage,'go','run','./internal/integration/fixture','/fixtures'])
  const dsn = readFileSync(resolve(data,'test.env'),'utf8').split('\n')
    .find(line=>line.startsWith('MYSQL_MIGRATION_DSN=')).slice('MYSQL_MIGRATION_DSN='.length)
  privateValues.push(dsn,readFileSync(resolve(data,'root-password'),'utf8'))
  const existingNetworks = docker(['network','ls','-q']).split(/\s+/).filter(Boolean)
  const inventory = docker(['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...existingNetworks])
  const [subnet] = verificationSubnets([...inventory.matchAll(/\d+\.\d+\.\d+\.\d+\/\d+/g)].map(m=>m[0]),1)
  docker(['network', 'create', '--internal', '--subnet',subnet,'--label', 'campus.assistant.test='+name, name])
  network = true
  docker(['run','--detach','--name',name,'--network',name,'--network-alias','mysql',
    '--label','campus.assistant.test='+name,'--env','MYSQL_ROOT_PASSWORD_FILE=/input/root-password',
    '--mount','type=bind,source='+data+',target=/input,readonly',
    '--mount','type=bind,source='+resolve('deploy/identity/mysql-entrypoint.sh')+',target=/wiring/mysql-entrypoint.sh,readonly',
    '--tmpfs','/run/mysql-tls','--tmpfs','/docker-entrypoint-initdb.d',
    '--entrypoint','/bin/sh',image,'/wiring/mysql-entrypoint.sh','mysqld','--require-secure-transport=ON',
    '--ssl-ca=/run/mysql-tls/ca.pem','--ssl-cert=/run/mysql-tls/server.pem','--ssl-key=/run/mysql-tls/server.key'])
  mysql = true
  docker(['exec', name, '/bin/sh', '-ec',
    'for i in $(seq 1 60); do mysqladmin ping --protocol=tcp --host=127.0.0.1 --silent && exit 0; sleep 1; done; exit 1'])
  if (tools) {
    verifyClassroomTools(go, dsn)
  } else if (live) {
    verifyAssistantLive({ name, data, go, goImage, dsn, docker, teaching, replay })
  } else {
  const test = grading ? 'TestAssignmentGradingIsolatedHTTPSMySQL' : 'TestAssistantIsolatedHTTPSMySQL'
  const result = docker(['run', ...go,'--network', name, '-e', 'ASSISTANT_TEST_DSN',
    ...(review?['-e','ASSIGNMENT_GRADE_REVIEW_TEST=1']:[]),
    ...(policies?['-e','SESSION_POLICIES_TEST=1']:[]),
    ...(learning?['-e','ASSIGNMENT_LEARNING_SKILLS_TEST=1']:[]),
    '--mount','type=bind,source='+data+',target=/fixtures,readonly',
    goImage, 'go', 'test', '-count=1', '-v', './internal/httpserver', '-run', '^'+test+'$'],
  180000, { ...process.env, ASSISTANT_TEST_DSN: dsn })
  assert.ok(result.includes('--- PASS: '+test))
  console.log(result)
  const restoreCheck = grading
    ? 'SELECT COUNT(*) FROM idf_test_1.assignment_grading_jobs d JOIN idf_test_0.assignment_grading_jobs s USING(task_id) WHERE s.rubric_version=1 AND d.rubric_version=s.rubric_version AND d.attempt_id=s.attempt_id AND (d.dispatch_epoch <=> s.dispatch_epoch) AND (d.grade_result <=> s.grade_result);'
    : 'SELECT t.status,t.last_seq,HEX(t.body),c.class_id,c.user_id FROM idf_test_1.assistant_turns t JOIN idf_test_1.assistant_conversations c ON c.id=t.conversation_id WHERE t.id=9 AND NOT EXISTS (SELECT 1 FROM idf_test_0.assistant_turns s WHERE s.id=t.id AND (s.status<>t.status OR s.body<>t.body OR s.last_seq<>t.last_seq OR s.attempt_id<>t.attempt_id));'
  const reviewCheck = review ? [
    'SELECT COUNT(*) FROM idf_test_1.submission_publications d JOIN idf_test_0.submission_publications s USING(submission_id,version) WHERE d.publication=s.publication;',
    'SELECT COUNT(*) FROM idf_test_1.publication_corrections d JOIN idf_test_0.publication_corrections s USING(submission_id,publication_version,criterion_id) WHERE d.version=s.version AND d.body=s.body;',
    'SELECT COUNT(*) FROM idf_test_1.correction_receipts d JOIN idf_test_0.correction_receipts s USING(submission_id,publication_version,criterion_id,request_key) WHERE d.digest=s.digest AND d.receipt=s.receipt;',
  ].join(' ') : ''
  const restored = docker(['exec',name,'/bin/sh','-ec',[
    'install -m 600 /input/backup-client.cnf /run/mysql-tls/assistant-backup.cnf',
    'mysqldump --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --single-transaction --set-gtid-purged=OFF idf_test_0 > /run/mysql-tls/assistant-backup.sql',
    'mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf idf_test_1 < /run/mysql-tls/assistant-backup.sql',
    'mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "'+restoreCheck+' '+reviewCheck+' SELECT version,dirty FROM idf_test_1.schema_migrations;"',
  ].join(' && ')])
  assert.equal(restored, review?'3\n2\n1\n2\n9\t0':grading?'3\n9\t0':'partial\t1\tE4B8ADE696ADE5898DE58685E5AEB9\t1\t1\n9\t0')
  if (grading) {
    const revisions = docker(['exec',name,'/bin/sh','-ec',
      'mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT COUNT(*),SUM(d.criteria=s.criteria) FROM idf_test_1.assignment_rubrics d JOIN idf_test_0.assignment_rubrics s USING(assignment_id,class_id,assignment_version,rubric_version); SELECT COUNT(*) FROM idf_test_1.assignment_grading_jobs d JOIN idf_test_0.assignment_grading_jobs s USING(task_id) WHERE s.rubric_version=2 AND d.rubric_version=2 AND d.attempt_id=s.attempt_id AND (d.dispatch_epoch <=> s.dispatch_epoch) AND (d.grade_result <=> s.grade_result);"'])
    assert.equal(revisions,'2\t2\n3')
    console.log('Both immutable rubric versions and the new version-2 submission binding survived restore; original three version-1 jobs retained')
    const routeRows = docker(['exec',name,'/bin/sh','-ec','mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT COUNT(*),SUM(d.route=s.route) FROM idf_test_1.assignment_grading_routes d JOIN idf_test_0.assignment_grading_routes s USING(task_id);"'])
    assert.equal(routeRows,'1\t1')
    console.log('Actual grading-route record survived independent restore')

  }
  if (!grading) {
    const files = docker(['exec',name,'/bin/sh','-ec',
      'mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT COUNT(*),SUM(d.submission_id IS NOT NULL),SUM(NOT(d.original <=> s.original) OR NOT(d.sha256 <=> s.sha256) OR NOT(d.extracted <=> s.extracted) OR NOT(d.student_id <=> s.student_id) OR NOT(d.class_id <=> s.class_id) OR NOT(d.submission_id <=> s.submission_id)) FROM idf_test_1.assignment_files d JOIN idf_test_0.assignment_files s USING(id) WHERE s.media_type=\'text/plain\';"'])
    assert.equal(files,'7\t1\t0')
    console.log('Seven answer originals and their owner/submission bindings survived independent backup restore')
    const images = docker(['exec',name,'/bin/sh','-ec',
      'mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT COUNT(*),SUM(d.submission_id IS NOT NULL),SUM(NOT(d.original <=> s.original) OR NOT(d.extracted <=> s.extracted) OR NOT(d.submission_id <=> s.submission_id)) FROM idf_test_1.assignment_files d JOIN idf_test_0.assignment_files s USING(id) WHERE s.media_type=\'image/png\';"'])
    assert.equal(images,'1\t1\t0')
    console.log('Unrecognized image original and manual submission binding survived restore')
    const p1Tables = {
      practice_generation_attempts:['draft_id','request_id','expected_version','attempt_id','state','suggestion'],
      assistant_answer_evidence:['turn_id','sources','source_digest'],
      assistant_answer_corrections:['turn_id','teacher_id','class_id','answer_digest','source_digest','reason','correction','version','state'],
      student_review_rechecks:['id','user_id','class_id','submission_id','publication_version','criterion_id','request_id','question','reference_answer','review_rule','student_answer','evidence','feedback','next_step','state','result','version','generation_attempt','assessment_attempt','answer_request','answer_version','deadline_at','created_at','updated_at'],
      classroom_course_nodes:['id','class_id','parent_id','name','version','active'],
      classroom_course_links:['class_id','kind','content_id','node_id','version'],
      assistant_context_presets:['id','user_id','class_id','name','node_id','sources','skill_ids','version','active'],
      assistant_personal_materials:['id','user_id','class_id','name','body','upload_digest'],
      learning_assignment_subjects:['assignment_id','class_id','subject'],
      learning_criterion_topics:['assignment_id','class_id','assignment_version','rubric_version','criterion_id','topic'],
      practice_drafts:['id','teacher_id','class_id','version','body','assignment_id','publish_key'],
      practice_assignments:['assignment_id','class_id'],
      practice_recipients:['assignment_id','class_id','student_id'],
      practice_origins:['assignment_id','class_id','student_id','submission_id','publication_version','criterion_id','rubric_version'],
      teacher_instruction_drafts:['id','user_id','class_id','request_id','request_digest','kind','goal','sources','title','body','exercise','criteria','deadline','version','state','attempt_id','converted','assignment_id','publish_request','publish_version','created_at','updated_at'],
      teacher_instruction_attempts:['id','draft_id','request_id','expected_version','state','deadline_at','created_at'],
      assistant_external_connections:['user_id','class_id','connection_id','version','name','endpoint','credential','auth_mode','state','enabled','catalogue','catalogue_digest','selected_tools'],
      assistant_memory_corrections:['user_id','class_id','original_topic','topic','evidence','version'],
      assistant_agent_steps:['turn_id','step_number','kind','name','state','summary','duration_ms'],
      assistant_external_consents:['conversation_id','connection_id','connection_version','catalogue_digest','argument_digest','tool_name','arguments','approved'],
    }
    for (const [table,columns] of Object.entries(p1Tables)) {
      const select='SELECT '+columns.map(c=>'HEX(CAST('+c+' AS BINARY))').join(',')+' FROM '
      const read=(schema)=>docker(['exec',name,'/bin/sh','-ec','mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "'+select+schema+'.'+table+' ORDER BY '+columns.slice(0,table==='practice_origins'?6:table==='assistant_agent_steps'?2:3).join(',')+';"'])
      const source=read('idf_test_0'),target=read('idf_test_1')
      assert.ok(source.length>0,'New P1 restore fixture must contain rows: '+table)
      assert.equal(target,source,'New P1 logical rows changed during restore: '+table)
    }
    console.log('P1 encrypted connections, correction versions, actual steps and exact-argument consents survived independent restore')

  }
  if (review) {
    const heads = schema => docker(['exec',name,'/bin/sh','-ec','mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT submission_id,version,COALESCE(CAST(published_at AS CHAR),\'legacy\') FROM '+schema+'.classroom_publication_heads ORDER BY submission_id;"'])
    const original=heads('idf_test_0');assert.ok(original.length>0);assert.equal(heads('idf_test_1'),original)
    console.log('Current publication pointers and real publication timestamps survived independent restore')
  }
  if (review) console.log('Separate schema 9 restore preserved both published grades, the correction and its two receipts')
  if (policies) {
    const read=schema=>docker(['exec',name,'/bin/sh','-ec','mysql --defaults-extra-file=/run/mysql-tls/assistant-backup.cnf --batch --skip-column-names -e "SELECT HEX(session_id),mode,COALESCE(CAST(created_at AS CHAR),\'unknown\'),COALESCE(CAST(last_rotated_at AS CHAR),\'unknown\'),absolute_expires_at,HEX(device) FROM '+schema+'.session_policies ORDER BY session_id;"'])
    const source=read('idf_test_0');assert.ok(source.includes('remember')&&source.includes('session')&&source.includes('legacy'));assert.equal(read('idf_test_1'),source)
    console.log('Session policy deadlines, legacy unknown dates and device descriptions survived independent restore without extension')
  }
  console.log(grading?'Separate schema 9 restore preserved the grading dispatches, cancellation and validated result':'Separate schema 9 backup restore preserved the interrupted turn, original owner and attempt')
  }
} finally {
  if (mysql) {
    assert.equal(docker(['inspect', '--format', '{{index .Config.Labels "campus.assistant.test"}}', name]), name)
    docker(['rm', '--force', '--volumes', name])
  }
  if (network) {
    assert.equal(docker(['network', 'inspect', '--format', '{{index .Labels "campus.assistant.test"}}', name]), name)
    docker(['network', 'rm', name])
  }
  if (built) docker(['image', 'rm', image])
  assert.equal(dirname(realpathSync(data)),realpathSync(resolve('output/assistant-test')))
  for (const entry of readdirSync(data,{withFileTypes:true})) {
    assert.ok(entry.isFile())
    unlinkSync(resolve(data,entry.name))
  }
  rmdirSync(data)
}
