"""Bounded mixed-PDF adapter around the byte-frozen selected OCR core."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unicodedata

CORE = Path(__file__).with_name('ocr_v2')
sys.path.insert(0, str(CORE))
from ocr_pdf import raster_size, one_page
from ocr_result import result_from_tsv
from ocr_orientation import restore_coordinates

ENGINE = 'tesseract-5.5.4-fast-8741641-osd6-script'
REASONS = {'corrupt', 'encrypted', 'unsupported_content', 'resource_limit', 'ocr_timeout', 'internal_failure'}


def layer_text(textpage):
    if textpage.count_chars() > 2097152:
        raise ValueError('resource_limit')
    text = unicodedata.normalize('NFC', textpage.get_text_bounded(errors='strict').replace('\r\n', '\n').replace('\r', '\n')).strip()
    if len(text.encode('utf-8')) > 2097152:
        raise ValueError('resource_limit')
    if not text or not any(c.isalnum() for c in text) or any(unicodedata.category(c) in ('Cc', 'Cs') and c not in '\n\t' for c in text):
        return None
    return text


def process_page(path, index):
    import pypdfium2 as pdfium
    with pdfium.PdfDocument(path) as document:
        page = document[index]
        try:
            width, height = raster_size(*page.get_size())
            textpage = page.get_textpage()
            try:
                text = layer_text(textpage)
            finally:
                textpage.close()
        finally:
            page.close()
    if text is not None:
        return dict(status='needs_review', engine=ENGINE, body=text, quality='acceptable_candidate',
                    pages=[dict(page=1, width=width, height=height, source='text_layer',
                                rotation_applied=0, char_start=0, char_end=len(text), words=[])])
    source = one_page(path, index)
    result = result_from_tsv([source['tsv']], [source['text']])
    return restore_coordinates(result, [source])


def emit(result):
    raw = json.dumps(result, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if len(raw) > 8388608:
        raise ValueError('resource_limit')
    sys.stdout.buffer.write(raw)


def process_pdf(path):
    import pypdfium2 as pdfium
    started = time.monotonic()
    data = Path(path).read_bytes()
    if not 0 < len(data) <= 10485760 or not data.startswith(b'%PDF-'):
        raise ValueError('resource_limit')
    with pdfium.PdfDocument(data) as document:
        count = len(document)
        if not 1 <= count <= 100:
            raise ValueError('resource_limit')
        for page in document:
            try:
                raster_size(*page.get_size())
            finally:
                page.close()
    result = dict(status='needs_review', engine=ENGINE, body='', quality='acceptable_candidate', pages=[])
    size, words = 0, 0
    for index in range(count):
        remaining = 180 - (time.monotonic() - started)
        if remaining <= 0:
            raise ValueError('ocr_timeout')
        with tempfile.TemporaryFile() as output:
            child = subprocess.run([sys.executable, '-B', __file__, '--page', str(path), str(index)],
                                   stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.DEVNULL,
                                   timeout=min(15, remaining))
            if output.tell() > 8388608:
                raise ValueError('resource_limit')
            if child.returncode == -9:
                raise ValueError('resource_limit')
            output.seek(0)
            page_result = json.load(output)
        if child.returncode or page_result.get('status') != 'needs_review':
            raise ValueError(page_result.get('reason', 'internal_failure'))
        text = page_result['body']
        start = len(result['body']) + (2 if index else 0)
        size += len(text.encode('utf-8')) + (2 if index else 0)
        if size > 2097152:
            raise ValueError('resource_limit')
        page = page_result['pages'][0]
        page.update(page=index+1, char_start=start, char_end=start+len(text))
        for word in page['words']:
            word['char_start'] += start
            word['char_end'] += start
        words += len(page['words'])
        if words > 100000:
            raise ValueError('resource_limit')
        result['body'] += ('\n\n' if index else '') + text
        result['pages'].append(page)
        if page_result['quality'] == 'low_quality':
            result['quality'] = 'low_quality'
    return result


def main():
    try:
        if sys.argv[1] == '--page':
            result = process_page(sys.argv[2], int(sys.argv[3]))
        else:
            path = Path(sys.argv[1])
            if not 0 < path.stat().st_size <= 10485760:
                raise ValueError('resource_limit')
            with path.open('rb') as stream:
                signature = stream.read(8)
            if not signature.startswith(b'%PDF-'):
                import os
                os.execv(sys.executable, [sys.executable, '-B', str(CORE/'ocr_process.py'), str(path)])
            result = process_pdf(path)
        emit(result)
        return 0
    except subprocess.TimeoutExpired:
        reason = 'ocr_timeout'
    except ValueError as error:
        reason = str(error) if str(error) in REASONS else ('resource_limit' if str(error) in ('page_pixel_limit', 'output_limit') else 'unsupported_content')
    except Exception as error:
        import pypdfium2 as pdfium
        import pypdfium2.raw as raw
        reason = 'encrypted' if isinstance(error, pdfium.PdfiumError) and error.err_code == raw.FPDF_ERR_PASSWORD else 'corrupt'
    emit(dict(status='failed', reason=reason))
    return 1


if __name__ == '__main__':
    sys.exit(main())
