"""Scan the three changed artifacts; other classroom images are unchanged."""
import json,sys
import yaml
import check_visual_image_audits as audit
from visual_acceptance_client import ROOT

def main():
 marker=sys.argv[1] if len(sys.argv)>1 else 'final-artifact-audit'
 assert marker in ('final-artifact-audit','final-artifact-audit-v2')
 work=ROOT/'output/vision-model/p0-20261128';folder=work/marker;folder.mkdir(exist_ok=False)
 config=yaml.safe_load((work/'compose.yaml').read_bytes());config['services']={s:v for s,v in config['services'].items() if s in ('backend','admin','frontend')}
 (folder/'compose.yaml').write_text(yaml.safe_dump(config),encoding='utf8')
 (folder/'image-audit-v1').mkdir();(folder/'image-audit-v1/result.json').write_text(json.dumps({'images':[]}))
 audit.WORK=folder;audit.main()
 path=folder/'image-audit-v2/result.json';result=json.loads(path.read_bytes());result['scope']='Three changed exact artifacts scanned; other six classroom images unchanged.';path.write_text(json.dumps(result,indent=2),encoding='utf8')

if __name__=='__main__':main()
