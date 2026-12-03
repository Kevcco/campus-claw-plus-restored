"""DI-SC-15/19/25: exact retained8 programs, separate HTTPS restore, zero provider calls."""
import datetime,hashlib,http.client,io,json,os,re,secrets,shutil,socket,ssl,subprocess,sys,time,traceback,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
C=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'));A=C['audit'];contract=json.loads((ROOT/'docs/contracts/semantic-https-rollback8-v1.json').read_text(encoding='utf-8'))
ID=C['run_id'];assert re.fullmatch(r'campus-schema8-https-[0-9a-f]{12}',ID)
ART=ROOT/'output/schema8-https-verify'/ID;ART.mkdir(parents=True)
R={'run_id':ID,'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'exit_code':1,'scope':'actual exact8 HTTPS isolated restore; no model gateway or project wallet mounted; not C3','steps':[],'cleanup':[],'project_model_calls':0,'real_budget_mounted':False}
projects=[];sensitive=[];started=time.monotonic()
sha=lambda b:hashlib.sha256(b).hexdigest()
def private(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False),encoding='utf-8')
def run(label,args,input=None,want=0,timeout=60,retry_desktop_inspect=False):
 limit=timeout if label.startswith(('remove own','verify exact owned','remove exact owned')) else min(timeout,max(1,300-(time.monotonic()-started)))
 deadline=time.monotonic()+limit
 def invoke(step,seconds):
  t=time.monotonic()
  result=subprocess.run(['docker',*args],cwd=ROOT,input=input,capture_output=True,timeout=seconds)
  R['steps'].append({'label':step,'exit_code':result.returncode,'expected':want,'duration_ms':round((time.monotonic()-t)*1000,3)})
  (ART/'private-diagnostics.txt').open('ab').write((step+'\n').encode()+result.stdout+result.stderr+b'\n')
  print(step+': exit '+str(result.returncode),flush=True)
  return result
 v=invoke(label,limit)
 # Compose may lose an inspect response after starting the correct containers.
 # Recheck this idempotent startup once, entirely inside the original deadline.
 desktop_inspect_error=rb'request returned 500 Internal Server Error for API route and version http://%2F%2F\.%2Fpipe%2FdockerDesktopLinuxEngine/v[0-9.]+/containers/[0-9a-f]{64}/json,'
 remaining=deadline-time.monotonic()
 if retry_desktop_inspect and want==0 and v.returncode!=0 and os.name=='nt' and remaining>=1 and re.search(desktop_inspect_error,v.stderr):
  v=invoke(label+' after transient Docker Desktop inspect error',remaining)
 assert v.returncode!=0 if want=='nonzero' else v.returncode==want,label+' failed; private diagnostic retained'
 return v

def subnets(n):
 ids=run('inventory network IDs',['network','ls','-q']).stdout.decode().split()
 raw=run('inventory occupied prefixes',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',*ids]).stdout.decode()
 import ipaddress
 occupied=[ipaddress.ip_network(x,strict=False) for x in re.findall(r'\d+\.\d+\.\d+\.\d+/\d+',raw)]
 values=[f'10.240.{i}.0/24' for i in range(256) if not any(ipaddress.ip_network(f'10.240.{i}.0/24').overlaps(x) for x in occupied)]
 assert len(values)>=n;return values[:n]

def make(copy=None):
 pid='campus-wiring-'+secrets.token_hex(6);d=ROOT/'output/identity-wiring'/pid;d.mkdir(parents=True);p={'id':pid,'d':d,'network':False,'configured':False};projects.append(p)
 if copy:
  for name in ['root-password','backup-client.cnf','initialize.sql','test.env','ca.pem','server.pem','server.key','https.pem','https.key']:shutil.copyfile(copy['d']/name,d/name)
 else:
  go=json.loads((ROOT/'scripts/toolchain.json').read_text())['goImage']
  run('generate new independent fixture TLS and users',['run','--rm','--network','none','-e','GOTOOLCHAIN=local','-v','campus-claw-plus-go-modules:/go/pkg/mod','-v','campus-claw-plus-go-cache:/root/.cache/go-build','--mount',f'type=bind,source={ROOT / "backend"},target=/src,readonly','--mount',f'type=bind,source={d},target=/fixtures','-w','/src',go,'go','run','./internal/integration/fixture','/fixtures'],timeout=35)
 app=dict(line.split('=',1) for line in (d/'test.env').read_text().splitlines());p['app']=app
 sensitive.extend([app['MYSQL_DSN'],app['MYSQL_MIGRATION_DSN'],app['DOCUMENT_PARSER_TOKEN'],app['DOCUMENT_OCR_TOKEN'],(d/'root-password').read_text()])
 proxy,data,ingress,parse,ocr=subnets(5);ip=proxy.split('/')[0].rsplit('.',1)[0]+'.254'
 run('create owned internal TLS proxy',['network','create','--internal','--label','campus.schema8.https='+pid,'--subnet',proxy,pid]);p['network']=True
 env={'HTTP_PORT':'18080','IDENTITY_STATE_DIR':str(d),'IDENTITY_PROXY_NETWORK':pid,'IDENTITY_PROXY_IP':ip,'IDENTITY_HTTPS_HOST':'campus.test','IDENTITY_HTTPS_PORT':'0','HTTPS_CERT_FILE':str(d/'https.pem'),'HTTPS_KEY_FILE':str(d/'https.key'),**{k:v for k,v in app.items() if k.startswith('DOCUMENT_')}}
 envfile=lambda values:'\n'.join(k+'='+json.dumps(v) for k,v in values.items())+'\n'
 (d/'compose.env').write_text(envfile(env),encoding='utf-8');(d/'admin.env').write_text(envfile({k:app[k] for k in ['MYSQL_DSN','MYSQL_MIGRATION_DSN','MYSQL_CA_FILE']}),encoding='utf-8')
 p['backend']={'MYSQL_DSN':app['MYSQL_DSN'],'MYSQL_CA_FILE':app['MYSQL_CA_FILE'],'AUTH_TRUSTED_ORIGIN':'https://campus.test'}
 (d/'backend.env').write_text(envfile(p['backend']),encoding='utf-8')
 auditdir=Path(C['audit_directory']);old=auditdir/'source8'
 services=json.loads(json.dumps(A['services']))
 services['frontend']['volumes']=[{'type':'bind','source':str(old/'deploy/identity'/name),'target':'/etc/nginx/templates/'+('identity-proxy.conf.template' if name.startswith('production') else name),'read_only':True} for name in ['nginx.conf.template','production-proxy.conf.template']]
 override={'services':services,'networks':{name:{'ipam':{'config':[{'subnet':prefix}]}} for name,prefix in zip(['data','ingress','document_parse','document_ocr'],[data,ingress,parse,ocr])}}
 private(d/'override.json',override)
 p['compose']=['compose','--project-name',pid,'--project-directory',str(ROOT),'--env-file',str(d/'compose.env'),'--file',str(old/'compose.yaml'),'--file',str(d/'override.json')];p['configured']=True
 cp(p,'validate retained six-role source8 Compose',['--profile','tools','config','--quiet'])
 cp(p,'start safe MySQL with new data volume',['up','--no-build','--pull','never','-d','--wait','--wait-timeout','65','mysql'],timeout=75)
 return p

def cp(p,label,args,**kw):return run(label,[*p['compose'],*args],**kw)
def mysql(p,sql=None,dump=False):
 tool=['mysqldump','--defaults-extra-file=/run/mysql-tls/backup-client.cnf','--single-transaction','--skip-comments','--hex-blob','--routines','--triggers','--set-gtid-purged=OFF','idf_test_0'] if dump else ['mysql','--defaults-extra-file=/run/mysql-tls/backup-client.cnf','--batch','--raw','--skip-column-names','idf_test_0']
 return cp(p,'consistent backup8' if dump else 'bounded owned database assertion/import',['exec','-T','mysql','sh','-c',"install -m 600 /input/backup-client.cnf /run/mysql-tls/backup-client.cnf && test \"$(stat -c '%a:%h' /run/mysql-tls/backup-client.cnf)\" = '600:1' && exec \"$@\"",'safe-mysql',*tool],input=sql,timeout=35).stdout

def admin(p,action,current=False,input=None,want=0):
 if not current:return cp(p,'original8 admin '+action,['run','--rm','-T','admin',action],input=input,want=want)
 override=p['d']/'current9-admin.json';private(override,{'services':{'admin':{'image':C['current_admin'],'pull_policy':'never'}}})
 return run('current9 offline admin '+action,[*p['compose'],'--file',str(override),'run','--rm','--no-deps','-T','admin',action],input=input,want=want)

def serve(p):
 cp(p,'serve audited exact8 HTTPS and private parsers',['up','--no-build','--pull','never','-d','--wait','--wait-timeout','50','backend','frontend','document-parser','document-ocr'],timeout=65,retry_desktop_inspect=True)
 cid=cp(p,'resolve own frontend',['ps','-q','frontend']).stdout.decode().strip()
 ports=json.loads(run('resolve loopback-only HTTPS port',['inspect','--format','{{json .NetworkSettings.Ports}}',cid]).stdout)
 b=ports['443/tcp'];assert len(b)==1 and b[0]['HostIp']=='127.0.0.1';p['port']=int(b[0]['HostPort']);p['origin']='https://campus.test:'+str(p['port'])
 p['backend']['AUTH_TRUSTED_ORIGIN']=p['origin'];(p['d']/'backend.env').write_text('\n'.join(k+'='+json.dumps(v) for k,v in p['backend'].items())+'\n',encoding='utf-8')
 cp(p,'apply own legitimate same-origin port',['up','--no-build','--pull','never','-d','--wait','--wait-timeout','30','backend'],timeout=40)
 ids=cp(p,'inspect only own6 mounted inputs',['ps','-q']).stdout.decode().split()
 configs=json.loads(run('prove no real wallet or model config mounted',['inspect',*ids]).stdout)
 assert all(not any('model-budget' in json.dumps(x.get('Mounts',[])) or 'campusclaw-model' in json.dumps(x.get('Mounts',[])) for _ in [0]) for x in configs)
 assert all(not any(k.startswith('MODEL_') or k.startswith('EMBEDDING_') for k in [v.split('=',1)[0] for v in x['Config']['Env']]) for x in configs)
 assert len(configs)==5 # admin is offline only
 assert {x['Config']['Labels']['com.docker.compose.service'] for x in configs}=={'mysql','backend','frontend','document-parser','document-ocr'}
 assert all(x['Config']['Image']==A['services'][x['Config']['Labels']['com.docker.compose.service']]['image'] for x in configs), 'Actual runtime artifact differs from audited immutable role'
 for x in configs:assert x['State']['Running'] and not x['State']['OOMKilled']
 request(p,'GET','/health',expected=200)

def request(p,method,path,body=None,token=None,key=None,ctype=None,expected=200):
 context=ssl.create_default_context(cafile=str(p['d']/'ca.pem'));context.minimum_version=ssl.TLSVersion.TLSv1_2
 conn=http.client.HTTPSConnection('campus.test',p['port'],timeout=3 if path=='/health' else 5,context=context)
 conn.sock=context.wrap_socket(socket.create_connection(('127.0.0.1',p['port']),conn.timeout),server_hostname='campus.test')
 headers={'Host':'campus.test:'+str(p['port']),'Origin':p['origin']}
 if token:headers['Authorization']='Bearer '+token
 if key:headers['Idempotency-Key']=key
 if isinstance(body,dict):body=json.dumps(body,ensure_ascii=False).encode();ctype='application/json'
 if ctype:headers['Content-Type']=ctype
 t=time.monotonic()
 try:
  conn.request(method,path,body,headers);response=conn.getresponse();raw=response.read(12*1024*1024+1);assert len(raw)<=12*1024*1024;h=dict(response.getheaders())
  assert response.status==expected,method+' '+path+' returned '+str(response.status)
  assert time.monotonic()-t<=(3 if path=='/health' else 5), 'Original public time limit exceeded'
  R.setdefault('http',[]).append({'method':method.lower(),'path':path,'status':response.status,'body_sha256':sha(raw),'request_id':h.get('X-Request-ID',h.get('X-Request-Id')),'duration_ms':round((time.monotonic()-t)*1000,3)})
  if 'application/json' in h.get('Content-Type',''):R.setdefault('responses',[]).append({'method':method.lower(),'path':path,'status':response.status,'body':json.loads(raw)}) if '/auth/' not in path else None
  return raw,h
 finally:conn.close()

def login(p,actor):
 raw,_=request(p,'POST','/api/v1/auth/login',{'username':actor['username'],'password':actor['password']});v=json.loads(raw);token=v['access_token'];sensitive.append(token);return token

def word():
 content=b'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Preserved Word original and trusted HTTPS recovery.</w:t></w:r></w:p></w:body></w:document>'
 b=io.BytesIO()
 with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');z.writestr('word/document.xml',content)
 return b.getvalue()

def upload(word):
 boundary='rollback8'+secrets.token_hex(8)
 raw=(f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nRetained8 Word\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="recovery.docx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()+word+f'\r\n--{boundary}--\r\n'.encode()
 return raw,'multipart/form-data; boundary='+boundary

def browser(p,source,word_id,digest,actor,phase):
 work=source['d']/'browser';work.mkdir(exist_ok=True)
 config={'root':str(ROOT),'work':str(work),'artifacts':str(ART),'origin':p['origin'],'ca':str(source['d']/'ca.pem'),'username':actor['username'],'password':actor['password'],'word_id':word_id,'title':'Retained8 Word','body':'Preserved Word original and trusted HTTPS recovery.','word_sha256':digest}
 private(work/'config.json',config)
 v=subprocess.run([sys.executable,'-B',str(ROOT/'scripts/schema8_https_browser.py'),str(work/'config.json'),phase],cwd=ROOT,capture_output=True,timeout=50)
 (ART/('private-browser-'+phase+'.txt')).write_bytes(v.stdout+v.stderr);assert v.returncode==0,'Real browser '+phase+' failed; private diagnostics retained'
 return json.loads((ART/('browser-'+phase+'.json')).read_text(encoding='utf-8'))

def snapshot(p,t,s,wid,accepted,submission,upload_raw,ctype,word_key,submit_body,submit_key,aid):
 business={}
 for name,path,token in [('txt','/api/v1/materials/1',t),('pdf','/api/v1/documents/91',t),('png','/api/v1/documents/92',t),('jpeg','/api/v1/documents/93',t),('docx','/api/v1/documents/'+wid,t),('ocr-status','/api/v1/documents/91/ocr',t),('ocr-revision','/api/v1/documents/91/ocr-revisions/2',t),('ocr-source','/api/v1/documents/91/ocr-source',t),('submission','/api/v1/submissions/'+submission['submission_id'],s),('task','/api/v1/tasks/'+submission['task_id'],s)]:
  raw,_=request(p,'GET',path,token=token);business[name]=sha(raw)
  if name=='task':task=json.loads(raw);assert task['status']=='pending' and task['attempt']==0
 for name,path in [('txt','/api/v1/materials/1/download'),('pdf','/api/v1/documents/91/download'),('png','/api/v1/documents/92/download'),('jpeg','/api/v1/documents/93/download'),('docx','/api/v1/documents/'+wid+'/download')]:business[name+'-original']=sha(request(p,'GET',path,token=t)[0])
 assert business['txt-original']==sha(b'old txt')
 raw,heads=request(p,'POST','/api/v1/documents',upload_raw,t,word_key,ctype,202);assert raw==accepted[0] and heads.get('Location')==accepted[1].get('Location')
 replay,_=request(p,'POST','/api/v1/assignments/'+aid+'/submissions',submit_body,s,submit_key,expected=202);assert replay==submission['_raw']
 return {'business':business,'formats':['txt','pdf','docx','png','jpeg'],'word_original_sha256':business['docx-original'],'word_202_sha256':sha(raw),'submission_202_sha256':sha(replay),'pending_status':task['status'],'pending_attempt':task['attempt']}

try:
 seed=(ROOT/contract['prepared8_seed']['path']).read_bytes();assert len(seed)==contract['prepared8_seed']['bytes'] and sha(seed)==contract['prepared8_seed']['sha256'];assert not re.search(rb'(?im)^(?:CREATE DATABASE|USE )',seed)
 source=make();mysql(source,seed);check=admin(source,'check')
 actors=[{'username':'restore8-'+role,'password':secrets.token_hex(24),'role':role,'class_keys':['ocr_migration_class']} for role in ['teacher','student']];sensitive.extend(x['password'] for x in actors)
 existing_class_name=bytes.fromhex(mysql(source,b"SELECT HEX(name) FROM classes WHERE stable_key='ocr_migration_class';").decode().strip()).decode('utf-8')
 admin(source,'initialize',input=json.dumps({'classes':[{'key':'ocr_migration_class','name':existing_class_name}],'users':actors}).encode())
 serve(source);teacher,student=[login(source,a) for a in actors]
 word_bytes=word();payload,ctype=upload(word_bytes);word_key='restore8-word-key-'+secrets.token_hex(8);accepted=request(source,'POST','/api/v1/documents',payload,teacher,word_key,ctype,202);wid=json.loads(accepted[0])['id']
 end=time.monotonic()+30
 while True:
  detail=json.loads(request(source,'GET','/api/v1/documents/'+wid,token=teacher)[0]);state=detail['document']['status']
  if state=='ready':break
  assert state not in ['failed','needs_ocr'] and time.monotonic()<end,'Word parse did not reach ready';time.sleep(.2)
 aid=json.loads(request(source,'POST','/api/v1/assignments',{'title':'Preserved pending assignment','description':'No executor is attached.','deadline':(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=2)).isoformat(timespec='milliseconds').replace('+00:00','Z')},teacher,expected=201)[0])['id']
 submit_body={'answer':'Preserved pending submission.','assignment_version':1};submit_key='restore8-submit-'+secrets.token_hex(8)
 raw,_=request(source,'POST','/api/v1/assignments/'+aid+'/submissions',submit_body,student,submit_key,expected=202);submission=json.loads(raw);submission['_raw']=raw
 R['browser_before']=browser(source,source,wid,sha(word_bytes),actors[0],'before')
 R['before']=snapshot(source,teacher,student,wid,accepted,submission,payload,ctype,word_key,submit_body,submit_key,aid)
 cp(source,'stop all source8 writers before consistent checkpoint',['stop','--timeout','15','frontend','backend','document-parser','document-ocr'],timeout=35)
 config_hashes={n:sha((source['d']/n).read_bytes()) for n in ['backend.env','admin.env','compose.env','override.json']}
 history8=mysql(source,b'SELECT version,up_sha256,down_sha256 FROM identity_migration_checksums ORDER BY version;');assert len(history8.splitlines())==8;R['history8_sha256']=sha(history8)
 dump=mysql(source,dump=True);(source['d']/'checkpoint8.sql').write_bytes(dump);R['backup']={'bytes':len(dump),'sha256':sha(dump)}
 assert mysql(source,b'SELECT version,dirty FROM schema_migrations;').decode().strip()=='8\t0'
 admin(source,'migrate',current=True);admin(source,'check',current=True)
 marker={'classes':[{'key':'post9-only-marker','name':'Post9 marker'}],'users':[{'username':'post9-only-actor','password':secrets.token_hex(24),'role':'teacher','class_keys':['post9-only-marker']}]}
 admin(source,'initialize',current=True,input=json.dumps(marker).encode());reject=admin(source,'check',want='nonzero')
 # The actual unchanged8 server must also fail exact schema9. No network ports or gateway are attached.
 old_server=cp(source,'original8 server refuses live9',['run','--rm','-T','--no-deps','backend'],want='nonzero',timeout=20)
 count=lambda p:int(mysql(p,b"SELECT COUNT(*) FROM users WHERE username='post9-only-actor';").decode().strip())
 assert count(source)==1
 R['source']={'project':source['id'],'before_target':8,'after_target':9,'original8_check_exit':check.returncode,'current9_check_exit':0,'old8_reject9_exit':reject.returncode,'old8_server_reject9_exit':old_server.returncode,'private_config_unchanged':config_hashes=={n:sha((source['d']/n).read_bytes()) for n in config_hashes},'post9_marker_before':1}
 restore_started=time.monotonic();restored=make(source);mysql(restored,dump);restoredcheck=admin(restored,'check');assert mysql(restored,b'SELECT version,up_sha256,down_sha256 FROM identity_migration_checksums ORDER BY version;')==history8;serve(restored)
 # Saved bearer sessions are reused as-is, with no login/refresh in this client.
 R['after']=snapshot(restored,teacher,student,wid,accepted,submission,payload,ctype,word_key,submit_body,submit_key,aid);R['saved_sessions_valid']=2
 R['browser']=browser(restored,source,wid,R['before']['word_original_sha256'],actors[0],'after')
 R['rto_ms']=round((time.monotonic()-restore_started)*1000,3);assert R['rto_ms']<=300000
 admin(source,'check',current=True);assert count(source)==1 and count(restored)==0
 R['source']['post9_marker_after']=1;R['restored']={'project':restored['id'],'target':8,'check8_exit':restoredcheck.returncode,'post9_marker':0,'backend_image':A['services']['backend']['image'],'admin_image':A['services']['admin']['image'],'frontend_image':A['services']['frontend']['image']}
 assert R['before']['business']==R['after']['business'];R['exit_code']=0
except BaseException as e:
 R['error']=str(e)
 for value in sensitive:R['error']=R['error'].replace(value,'<private>')
 (ART/'private-exception.txt').write_text(traceback.format_exc(),encoding='utf-8');print(R['error'],flush=True)
finally:
 for p in reversed(projects):
  try:
   if p['configured']:
    cp(p,'remove own project and test data only',['--profile','tools','down','--volumes','--timeout','15'],timeout=35);R['cleanup'].append({'project':p['id'],'resource':'project-and-test-volume','ok':True})
   if p['network']:
    info=json.loads(run('verify exact owned proxy label',['network','inspect',p['id']]).stdout)[0];assert info['Labels']['campus.schema8.https']==p['id']
    run('remove exact owned proxy',['network','rm',p['id']]);R['cleanup'].append({'project':p['id'],'resource':'proxy','ok':True})
   assert p['d'].parent==ROOT/'output/identity-wiring' and re.fullmatch(r'campus-wiring-[0-9a-f]{12}',p['id'])
   shutil.rmtree(p['d'])
  except BaseException:R['exit_code']=1;R['cleanup'].append({'project':p['id'],'ok':False})
 R['finished_at']=datetime.datetime.now(datetime.timezone.utc).isoformat();R['duration_ms']=round((time.monotonic()-started)*1000,3)
 private(ART/'results.json',R);private(ART.parent/'results.json',R)
print('retained8 HTTPS runtime exit '+str(R['exit_code']),flush=True);sys.exit(R['exit_code'])
