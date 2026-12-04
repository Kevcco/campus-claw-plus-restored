import json
from pathlib import Path
import subprocess
import sys
from ocr_pdf import recognize_pdf
from ocr_image import recognize_image
from ocr_result import result_from_tsv
from ocr_orientation import restore_coordinates

if __name__ == '__main__':
    try:
        signature = Path(sys.argv[1]).read_bytes()[:8]
        pages = (recognize_pdf(sys.argv[1]) if signature.startswith(b'%PDF-') else recognize_image(sys.argv[1]))['pages']
        result = result_from_tsv([p['tsv'] for p in pages], [p['text'] for p in pages])
        result = restore_coordinates(result, pages)
        if any((p['width'], p['height']) != (r['width'], r['height']) for p, r in zip(pages, result['pages'])):
            raise ValueError('image_corrupt')
        if len(json.dumps(result, ensure_ascii=False).encode()) > 8_388_608:
            raise ValueError('output_limit')
        code = 0
    except subprocess.TimeoutExpired:
        result, code = dict(status='failed', reason='ocr_timeout'), 1
    except ValueError as error:
        reason = 'resource_limit' if str(error) in ('output_limit', 'response_limit', 'page_pixel_limit', 'page_count_limit', 'resource_limit') else ('corrupt' if str(error) == 'image_corrupt' else (str(error) if str(error) in ('internal_failure', 'ocr_timeout') else 'unsupported_content'))
        result, code = dict(status='failed', reason=reason), 1
    except Exception:
        result, code = dict(status='failed', reason='corrupt'), 1
    print(json.dumps(result, ensure_ascii=False, separators=(',', ':')))
    sys.exit(code)
