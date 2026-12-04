"""Self-authored mixed-source integration fixtures; no benchmark gold."""
import hashlib
import json
from pathlib import Path
import sys
from reportlab.pdfgen import canvas
from reportlab.lib.pdfencrypt import StandardEncryption

root = Path(__file__).parent
image = Path(sys.argv[1])
if hashlib.sha256(image.read_bytes()).hexdigest() != '134d0284239aafc50e9b0999f4a02d911b76d870768c5a412a9f2ece0c8806f5':
    raise SystemExit('Development image changed')
size = (1654*72/200, 2339*72/200)
def text_page(c, text):
    c.setFont('Helvetica', 18)
    c.drawString(40, size[1]-80, text)
    c.showPage()
for name in ['mixed', 'text-only', 'partial-blank', 'encrypted', 'oversized', 'too-many']:
    encryption = StandardEncryption('fixture-password', ownerPassword='fixture-owner', strength=128) if name == 'encrypted' else None
    c = canvas.Canvas(str(root/(name+'.pdf')), pagesize=size, pageCompression=1, invariant=1, encrypt=encryption)
    if name == 'oversized':
        c.setPageSize((7200, 7200)); c.drawString(40, 7000, 'Oversized fixture'); c.showPage()
    elif name == 'too-many':
        for i in range(101): text_page(c, 'Page count boundary '+str(i+1))
    else:
        text_page(c, 'Text layer must survive exactly: Campus 2026.')
        if name == 'mixed':
            c.drawImage(str(image), 0, 0, *size); c.showPage()
            text_page(c, 'Final text page preserves punctuation: A+B=3.')
        elif name == 'partial-blank':
            c.showPage()
    c.save()
(root/'corrupt.pdf').write_bytes(b'%PDF-1.7\nnot a valid PDF\n%%EOF')
files = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.glob('*.pdf'))}
(root/'manifest.json').write_bytes((json.dumps(dict(purpose='development-only mixed-PDF integration, not blind evaluation', generator_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), reportlab='4.4.9', scan_input='ocr-v1/development-positive/dev-03.png', scan_input_sha256=hashlib.sha256(image.read_bytes()).hexdigest(), files=files), indent=2)+'\n').encode())
