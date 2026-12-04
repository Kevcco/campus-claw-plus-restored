"""Own isolated eight-service acceptance classroom; never mutate the user's stack.

Private configuration stays under the previously ACL-restricted vision directory.
The shared real budget volumes are external and are never removed by cleanup.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,os,re,secrets,shutil,socket,subprocess,sys,time
from pathlib import Path
import yaml

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'output/vision-model/acceptance-v1'

def run(args,*,input=None,timeout=120,label='operation'):
 result=subprocess.run(args,input=input,capture_output=True,cwd=ROOT,timeout=timeout)
 (WORK/(re.sub('[^a-z0-9-]','-',label)+'.log')).write_bytes(result.stdout+result.stderr)
 if result.returncode:raise RuntimeError(label+' failed; private diagnostic retained')
 return result.stdout

def main():
 WORK.mkdir(exist_ok=True)
 state=WORK/'site.json'
 if state.exists():
  site=json.loads(state.read_bytes());project=site['project']
 else:
  project='campus-visual-'+secrets.token_hex(5)
  with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
  site={'project':project,'origin':'https://localhost:'+str(port)}
  state.write_text(json.dumps(site),encoding='utf8')
 assert re.fullmatch('campus-visual-[a-f0-9]{10}',project)
 compose=['docker','compose','-p',project,'-f',str(WORK/'compose.yaml')]
 if not (WORK/'prepared.json').exists():
  config=yaml.safe_load((ROOT/'output/classroom-local/compose.yaml').read_text())
  # Use fresh networks, database and accounts. No original work can be claimed.
  serialized=json.dumps(config).replace('10.240.','10.246.')
  config=json.loads(serialized);config['name']=project
  for name,network in config['networks'].items():
   network['name']=project+'_'+name
   if network.get('external'):
    network.pop('external');network['internal']=True;network['ipam']={'config':[{'subnet':'10.246.24.0/24'}]}
  config['volumes']['mysql-data']['name']=project+'_mysql-data'
  services=config['services']
  services['frontend']['ports'][0]['published']=site['origin'].rsplit(':',1)[1]
  services['frontend']['environment']['IDENTITY_HTTPS_HOST']=site['origin'].split('//')[1]
  services['backend']['environment'].update(AUTH_TRUSTED_ORIGIN=site['origin'],VISUAL_GRADING_ENABLED='true',MCP_ENABLED_CLASS_ID='1')
  vision=dict(line.split('=',1) for line in (WORK.parent/'.env').read_text().splitlines() if '=' in line)
  services['model-gateway']['environment'].update({k:vision[k] for k in ('VISION_API_KEY','VISION_BASE_URL')})
  services['model-gateway']['environment']['VISION_ENABLED']='true'
  services['model-gateway']['environment']['VISION_APPROVED_PROFILE_SHA256']=hashlib.sha256((ROOT/'docs/contracts/assistant-v1/qwen3-vl-plus.profile.json').read_bytes()).hexdigest()
  gateway=Path(run(['node','scripts/prepare-assistant-gateway.mjs'],label='prepare-gateway').decode().strip())
  ocr=Path(run([sys.executable,'scripts/prepare_visual_ocr.py'],label='prepare-visual-ocr').decode().strip())
  # A digest-only FROM is not a repository reference. Tag the exact local base.
  base=project+':ocr-base'
  run(['docker','tag','sha256:f19066423ce50a31ae19e5188e9abae1a90f90509efd9f4bc57318c016dcc7a0',base],label='tag-owned-base')
  builds=[('backend',ROOT/'backend','Dockerfile',[]),('admin',ROOT/'backend','Dockerfile.identity',['--target','admin']),('frontend',ROOT/'frontend','Dockerfile',['--build-arg','CAMPUS_LEARNING_UI=1']),('model-gateway',gateway,'Dockerfile',[]),('document-ocr',ocr,'Dockerfile',['--build-arg','OCR_BASE='+base])]
  def build(item):
   name,context,dockerfile,extra=item
   run(['docker','build','--pull=false','--label','campus.visual.owner='+project,'-t',project+':'+name,'-f',str(context/dockerfile),*extra,str(context)],timeout=300,label='build-'+name)
   print('Built '+name,flush=True)
  with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(build,builds))
  for name,_,_,_ in builds:services[name]['image']=project+':'+name
  for service in services.values():service.pop('build',None)
  (WORK/'compose.yaml').write_text(yaml.safe_dump(config,allow_unicode=True),encoding='utf8')
  users={role:{'username':'visual-'+role,'password':secrets.token_urlsafe(24),'role':'teacher' if role=='teacher' else 'student','class_keys':['visual-b' if role=='visitor' else 'visual-a']} for role in ('teacher','student','peer','visitor')}
  (WORK/'accounts.json').write_text(json.dumps(users),encoding='utf8')
  (WORK/'prepared.json').write_text(json.dumps({'images':[project+':'+x[0] for x in builds],'project':project}),encoding='utf8')
 run([*compose,'up','-d','--no-build','--pull','never','--wait','--wait-timeout','90','mysql'],label='start-owned-db',timeout=100)
 if not (WORK/'installed.once').exists():
  for action in ('migrate','assistant-install','assignment-grading-install','grade-review-install','visual-grading-install','assignment-transcriptions-install'):
   run([*compose,'run','--rm','--no-deps','-T','admin',action],label='install-'+action,timeout=180)
  users=json.loads((WORK/'accounts.json').read_bytes())
  seed={'classes':[{'key':'visual-a','name':'视觉验收 A'},{'key':'visual-b','name':'视觉验收 B'}],'users':list(users.values())}
  run([*compose,'run','--rm','--no-deps','-T','admin','initialize'],input=json.dumps(seed).encode(),label='seed-owned-participants')
  sql=(ROOT/'deploy/identity/public-audit-v1.sql').read_bytes()
  command='set -eu; f=$(mktemp /run/mysql-tls/visual-client.XXXXXX); trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; mysql --defaults-extra-file="$f" idf_test_0'
  run(['docker','exec','-i',project+'-mysql-1','sh','-c',command],input=sql,label='install-public-audit')
  (WORK/'installed.once').write_text('New disposable database only.\n')
 run([*compose,'up','-d','--no-build','--pull','never','--wait','--wait-timeout','90'],label='start-owned-classroom',timeout=110)
 print(json.dumps({'origin':site['origin'],'project':project,'ready':True}))

if __name__=='__main__':main()
