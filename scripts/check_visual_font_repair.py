"""Compare all frozen inputs before/after a font-only artifact repair, no models."""
import hashlib,json,subprocess
from evaluate_visual_quality import EVAL,CORPUS,load
from visual_acceptance_client import ROOT,WORK

def main():
 folder=EVAL/'font-repair-v1';folder.mkdir(exist_ok=False)
 _,rows=load('formal');(folder/'files.json').write_text(json.dumps([{'id':r['id'],'file':r['file']} for r in rows]),encoding='utf8')
 code="""import sys,json;from pathlib import Path;sys.path.insert(0,'/app');from visual_pages_process import render
for item in json.loads(Path('/out/files.json').read_bytes()):
 Path('/out/'+item['id']+'-pages.json').write_text(json.dumps(render('/corpus/'+item['file'])))
"""
 image='campus-visual-8d58615640:ocr-font-candidate'
 run=subprocess.run(['docker','run','--rm','--network','none','--read-only','--cpus','1','--memory','512m','--tmpfs','/tmp:rw,size=128m','--mount','type=bind,source='+str(CORPUS)+',target=/corpus,readonly','--mount','type=bind,source='+str(folder)+',target=/out','--entrypoint','python',image,'-c',code],capture_output=True,timeout=180)
 assert run.returncode==0,'Font-only native comparison failed'
 report={'success':True,'model_calls':0,'cases':[],'changed':[],'image':subprocess.check_output(['docker','image','inspect','--format','{{.Id}}',image]).decode().strip()}
 for row in rows:
  old=json.loads((EVAL/'formal'/(row['id']+'-input.json')).read_bytes());pages=json.loads((folder/(row['id']+'-pages.json')).read_bytes())
  assert len(pages)==len(old['pages'])
  changed=any(a['sha256']!=b['sha256'] for a,b in zip(pages,old['pages']))
  report['cases'].append({'id':row['id'],'page_count':len(pages),'pixels_changed':changed,'old_sha256':[p['sha256'] for p in old['pages']],'new_sha256':[p['sha256'] for p in pages]})
  if changed:report['changed'].append(row['id'])
  (folder/(row['id']+'-input.json')).write_text(json.dumps({**old,'pages':pages},ensure_ascii=False),encoding='utf8')
 (folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 print(json.dumps({'success':True,'changed':report['changed'],'unchanged':40-len(report['changed'])}))
if __name__=='__main__':main()
