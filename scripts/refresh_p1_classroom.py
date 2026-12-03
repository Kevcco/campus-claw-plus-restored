"""Refresh only the owned P1 candidate; no reset, no seed replay."""
import json,subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from prepare_p1_classroom import ROOT,WORK,run
site=json.loads((WORK/'site.json').read_bytes());project=site['project'];assert project=='campus-visual-e54f0c020d'
compose=['docker','compose','-p',project,'-f',str(WORK/'compose.yaml')]
gateway=Path(run(['node','scripts/prepare-assistant-gateway.mjs'],label='p1-refresh-gateway-prepare').decode().strip())
builds=[('backend','Dockerfile',[]),('admin','Dockerfile.identity',['--target','admin']),('frontend','Dockerfile',['--build-arg','CAMPUS_LEARNING_UI=1']),('model-gateway','Dockerfile',[])]
def build(item):
 name,file,extra=item;context=gateway if name=='model-gateway' else ROOT/('frontend' if name=='frontend' else 'backend')
 run(['docker','build','--pull=false','--label','campus.visual.owner='+project,'-t',project+':'+name,'-f',str(context/file),*extra,str(context)],timeout=300,label='refresh-build-'+name)
 print('Refreshed '+name,flush=True)
with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(build,builds))
run([*compose,'stop','backend'],label='refresh-stop-owned-backend')
for action in ('assistant-install','assignment-grading-install','visual-grading-install'):
 run([*compose,'run','--rm','--no-deps','-T','admin',action],label='refresh-'+action,timeout=120)
run([*compose,'up','-d','--no-build','--pull','never','--wait','--wait-timeout','90'],timeout=110,label='refresh-owned-classroom')
print('Owned P1 candidate healthy')
