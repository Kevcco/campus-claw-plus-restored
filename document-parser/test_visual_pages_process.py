"""VI-01/02: real native rendering, whole-page coverage and admission boundaries."""
import base64,hashlib,json,subprocess,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,'/app')
from visual_pages_process import render

class VisualPagesTests(unittest.TestCase):
 def test_phone_jpeg_trailer_and_corrupt_boundaries(self):
  original=(Path('/inputs')/'printed-chinese.jpg').read_bytes()
  expected=render('/inputs/printed-chinese.jpg')[0]
  with tempfile.TemporaryDirectory() as folder:
   path=Path(folder)/'phone.jpg'
   # APP metadata may contain EOI-looking bytes: do not cut at the first match.
   comment=b'phone\xff\xd9metadata'
   decorated=original[:2]+b'\xff\xfe'+(len(comment)+2).to_bytes(2,'big')+comment+original[2:]
   for source in (original,decorated):
    for trailer in (b'',bytes(range(24)),b'\0'*4096):
     with self.subTest(trailer=len(trailer),metadata=source!=original):
      raw=source+trailer;path.write_bytes(raw)
      self.assertEqual(render(path)[0]['sha256'],expected['sha256'])
      self.assertEqual(path.read_bytes(),raw)
   for raw in (original[:-2],original[:-20]+b'\0'*24,original+b'\0'*4097,original+original,original+b'%PDF-1.7',original+b'\x89PNG\r\n\x1a\n',original+b'PK\x03\x04'):
    path.write_bytes(raw)
    with self.subTest(size=len(raw)),self.assertRaises(Exception):render(path)

 def test_originals_and_page_coverage(self):
  for name,count in [('printed-chinese.png',1),('printed-chinese.jpg',1),('rotated-90.png',1),('blank.png',1),('scan.pdf',1),('text-layer.pdf',1),('mixed-two-pages.pdf',2),('same-page-mixed.pdf',1)]:
   with self.subTest(name=name):
    path=Path('/inputs')/name;before=path.read_bytes();pages=render(path)
    self.assertEqual(len(pages),count);self.assertEqual(before,path.read_bytes())
    self.assertTrue(all(type(p['text_only']) is bool for p in pages))
    if name!='text-layer.pdf':self.assertFalse(all(p['text_only'] for p in pages))
    for i,p in enumerate(pages):
     self.assertEqual(p['page'],i+1);self.assertLessEqual(p['width']*p['height'],2_000_000)
     data=base64.b64decode(p['png_base64'],validate=True)
     self.assertEqual(hashlib.sha256(data).hexdigest(),p['sha256']);self.assertTrue(data.startswith(b'\x89PNG'))
 def test_page_limit_not_truncation(self):
  self.assertEqual(len(render('/boundaries/twelve.pdf')),12)
  for name in ('thirteen.pdf','oversize.png','broken.png','broken.pdf','encoded-over-limit.pdf'):
   with self.subTest(name=name),self.assertRaises(Exception):render('/boundaries/'+name)
 def test_same_page_image_remains_in_raster(self):
  # A mixed page cannot collapse to the text header: compare derivatives of
  # its native-only and mixed originals, not OCR's self-reported confidence.
  native=render('/inputs/text-layer.pdf')[0]
  mixed=render('/inputs/same-page-mixed.pdf')[0]
  self.assertNotEqual(native['sha256'],mixed['sha256'])
  self.assertTrue(native['text_only']);self.assertFalse(mixed['text_only'])

if __name__=='__main__':unittest.main()
