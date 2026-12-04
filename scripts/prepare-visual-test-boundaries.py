from pathlib import Path
from PIL import Image
from pypdf import PdfWriter
root=Path(__file__).resolve().parents[1]/'output/visual-grading-boundaries'
root.mkdir(parents=True,exist_ok=True)
for count,name in [(12,'twelve.pdf'),(13,'thirteen.pdf')]:
 writer=PdfWriter()
 for _ in range(count):writer.add_blank_page(width=300,height=300)
 with (root/name).open('wb') as f:writer.write(f)
Image.new('RGB',(4000,3001),'white').save(root/'oversize.png')
(root/'broken.png').write_bytes(b'\x89PNG\r\n\x1a\ninvalid')
(root/'broken.pdf').write_bytes(b'%PDF-1.4\ninvalid')
(root/'encoded-over-limit.pdf').write_bytes(b'%PDF-'+b' '*(4*1024*1024))
print('Visual rendering boundary fixtures prepared')
