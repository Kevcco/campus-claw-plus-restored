"""Prepare public-only optional OCR context with pinned licensed CJK fallback."""
import hashlib,json,shutil,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]

def main():
 folder=ROOT/'output/visual-ocr-runtime/context';folder.mkdir(parents=True,exist_ok=True)
 fonts=folder/'visual-fonts';fonts.mkdir(exist_ok=True)
 lock=json.loads((ROOT/'document-parser/visual-fonts.lock.json').read_bytes())
 for item in lock['files']:
  target=fonts/item['name'];old=ROOT/'output/04-document-parsing-2026-11-13/output/fixture-fonts'/item['name']
  if target.exists():data=target.read_bytes()
  elif old.exists():data=old.read_bytes()
  else:
   with urllib.request.urlopen(item['source'],timeout=60) as response:data=response.read(item['bytes']+1)
  assert len(data)==item['bytes'] and hashlib.sha256(data).hexdigest()==item['sha256'],'Unverified font payload'
  target.write_bytes(data)
 for name in ('assignment_ocr_server.py','assignment_ocr_service.py','assignment_line_process.py','assignment_document_process.py','visual_pages_process.py','visual-fonts.lock.json'):
  shutil.copyfile(ROOT/'document-parser'/name,folder/name)
 shutil.copyfile(ROOT/'document-parser/AssignmentOCR.Dockerfile',folder/'Dockerfile')
 print(str(folder))
if __name__=='__main__':main()
