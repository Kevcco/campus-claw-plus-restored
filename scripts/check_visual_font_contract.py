"""Free regression: absent CJK glyphs and corrupt/missing font startup guard."""
import base64,json,os,secrets,subprocess
from pathlib import Path
from PIL import Image,ImageChops
from visual_acceptance_client import ROOT,WORK
from evaluate_visual_quality import RENDER

def main():
 folder=WORK/'font-contract-v1';folder.mkdir(exist_ok=False)
 source=WORK/'font-diagnostic-v1/font-check.pdf';assert source.exists()
 candidate='campus-visual-8d58615640:ocr-font-candidate'
 rendered=[]
 for label,image in [('old','campus-visual-8d58615640:document-ocr'),('fixed',candidate)]:
  child=subprocess.run(['docker','run','--rm','--network','none','--read-only','--memory','512m','--tmpfs','/tmp:rw,size=128m','-i','--entrypoint','python',image,'-c',RENDER],input=source.read_bytes(),capture_output=True,timeout=30)
  assert child.returncode==0
  pages=json.loads(child.stdout);assert len(pages)==1
  dest=folder/(label+'.png');dest.write_bytes(base64.b64decode(pages[0]['png_base64']));rendered.append(Image.open(dest).convert('RGB'))
 assert rendered[0].size==rendered[1].size
 # Diagnostic contains only ordinary Chinese characters and digits, independent
 # of the formal problems. Missing text must change the actual output pixels.
 difference=ImageChops.difference(*rendered).convert('L')
 changed=sum(n for v,n in enumerate(difference.histogram()) if v>10)
 assert changed>1000,'CJK fallback had no material effect'
 empty=folder/'missing-fonts';empty.mkdir()
 corrupt=folder/'corrupt-fonts';corrupt.mkdir()
 lock=json.loads((ROOT/'document-parser/visual-fonts.lock.json').read_bytes())
 for item in lock['files']:(corrupt/item['name']).write_bytes(b'corrupt')
 env={**os.environ,'DOCUMENT_OCR_TOKEN':secrets.token_hex(32)}
 for path in (empty,corrupt):
  child=subprocess.run(['docker','run','--rm','--network','none','--read-only','--memory','512m','-e','DOCUMENT_OCR_TOKEN','--mount','type=bind,source='+str(path)+',target=/usr/share/fonts/truetype,readonly',candidate],capture_output=True,timeout=15,env=env)
  assert child.returncode==1,'Missing or corrupt font did not block startup'
  events=[json.loads(line) for line in child.stderr.splitlines() if line.strip()]
  assert len(events)==1 and events[0]['level']=='ERROR' and env['DOCUMENT_OCR_TOKEN'].encode() not in child.stderr
 report={'success':True,'changed_pixels':changed,'missing_and_corrupt_fonts_rejected':True,'model_calls':0,'font_sha256':lock['files'][0]['sha256']}
 (folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report))
if __name__=='__main__':main()
