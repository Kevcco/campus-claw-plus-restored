"""Free independent font diagnosis; never mutate the in-flight frozen runtime."""
import base64,hashlib,json,shutil,subprocess
from pathlib import Path
import fitz
from visual_acceptance_client import ROOT,WORK

def main():
 folder=WORK/'font-diagnostic-v1';folder.mkdir(exist_ok=False)
 font=ROOT/'output/04-document-parsing-2026-11-13/output/fixture-fonts/NotoSansSC.ttf'
 assert hashlib.sha256(font.read_bytes()).hexdigest()=='a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
 shutil.copyfile(font,folder/'NotoSansSC.ttf')
 doc=fitz.open();p=doc.new_page(width=400,height=180);p.insert_text((20,50),'独立中文字形检查：平方米、厘米、克。123',fontname='china-s',fontsize=20);doc.save(folder/'font-check.pdf');doc.close()
 command="import sys,json;sys.path.insert(0,'/app');from visual_pages_process import render;print(json.dumps(render('/fixture/font-check.pdf')))"
 for fixed in (False,True):
  args=['docker','run','--rm','--network','none','--read-only','--memory','512m','--tmpfs','/tmp:rw,size=64m','--mount','type=bind,source='+str(folder)+',target=/fixture,readonly']
  if fixed:args+=['--mount','type=bind,source='+str(folder/'NotoSansSC.ttf')+',target=/usr/share/fonts/truetype/NotoSansSC.ttf,readonly']
  args+=['--entrypoint','python','campus-visual-8d58615640:document-ocr','-c',command]
  result=subprocess.run(args,capture_output=True,timeout=25);assert result.returncode==0
  page=json.loads(result.stdout)[0];(folder/('with-font.png' if fixed else 'without-font.png')).write_bytes(base64.b64decode(page['png_base64']))
 print('Saved two diagnostic rasters; zero model calls')
if __name__=='__main__':main()
