"""Bounded single-line assignment OCR; frozen general-document core is untouched."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
sys.path.insert(0,str(Path(__file__).with_name('ocr_v2')))
from ocr_image import admitted_image
from ocr_result import result_from_tsv

def recognize(path):
    raw=Path(path).read_bytes()
    if not raw.startswith(b'\x89PNG\r\n\x1a\n'): raise ValueError('corrupt')
    pixels,_=admitted_image(raw)
    with tempfile.TemporaryDirectory(prefix='assignment-line-') as directory:
        image=Path(directory)/'line.png';image.write_bytes(pixels)
        prefix=Path(directory)/'result'
        run=subprocess.run(['tesseract',str(image),str(prefix),'--oem','1','--psm','7','-l','eng+chi_sim','--dpi','200','txt','tsv'],capture_output=True,timeout=9)
        if run.returncode: raise ValueError('internal_failure')
        if prefix.with_suffix('.txt').stat().st_size>2097152 or prefix.with_suffix('.tsv').stat().st_size>8388608: raise ValueError('resource_limit')
        result=result_from_tsv([prefix.with_suffix('.tsv').read_text(encoding='utf-8')],[prefix.with_suffix('.txt').read_text(encoding='utf-8')])
        result['quality']='low_quality' # Handwriting remains a candidate to verify.
        return result

if __name__=='__main__':
    try: result=recognize(sys.argv[1])
    except subprocess.TimeoutExpired: result={'status':'failed','reason':'ocr_timeout'}
    except Exception: result={'status':'failed','reason':'unsupported_content'}
    print(json.dumps(result,ensure_ascii=False,separators=(',',':')))
    sys.exit(0 if result.get('status')=='needs_review' else 1)
