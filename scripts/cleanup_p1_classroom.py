"""Remove this candidate only after verified local deployment; retain private receipts."""
import json,subprocess
import yaml
from prepare_p1_classroom import WORK,run

def main():
 assert json.loads((WORK/'deployment-v1/result.json').read_bytes())['success']
 assert json.loads((WORK/'deployed-browser-v1/result.json').read_bytes())['success']
 config=yaml.safe_load((WORK/'compose.yaml').read_bytes());project=config['name'];assert project=='campus-visual-e54f0c020d'
 assert config['volumes']['mysql-data']['name']==project+'_mysql-data'
 assert all(k=='mysql-data' or v.get('external') for k,v in config['volumes'].items())
 ids=run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project],label='cleanup-owned-list').decode().split()
 if ids:
  states=json.loads(run(['docker','inspect',*ids],label='cleanup-owned-inspect'))
  assert all(s['Config']['Labels']['com.docker.compose.project']==project for s in states)
 run(['docker','compose','-p',project,'-f',str(WORK/'compose.yaml'),'down','--volumes','--remove-orphans'],timeout=90,label='cleanup-owned-stack')
 assert not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project],label='cleanup-owned-check').strip()
 assert not run(['docker','volume','ls','-q','--filter','name=^'+project+'_'],label='cleanup-volume-check').strip()
 assert not run(['docker','network','ls','-q','--filter','label=com.docker.compose.project='+project],label='cleanup-network-check').strip()
 for service in ('backend','frontend','admin','model-gateway'):
  tag=project+':'+service
  assert run(['docker','image','inspect','--format','{{index .Config.Labels "campus.visual.owner"}}',tag],label='cleanup-image-owner-'+service).decode().strip()==project
  run(['docker','image','rm',tag],label='cleanup-image-'+service)
 for volume in ('campusclaw-model-budget-v1','campusclaw-model-runtime-binding-v1'):run(['docker','volume','inspect','--format','{{.Name}}',volume],label='cleanup-shared-'+volume)
 (WORK/'cleanup-result.json').write_text(json.dumps({'success':True,'own_stack_removed':True,'own_image_tags_removed':4,'shared_budget_volumes_preserved':True,'private_markers_and_backups_retained':True},indent=2))
 print('Owned candidate cleaned; original classroom and shared volumes preserved')
if __name__=='__main__':main()
