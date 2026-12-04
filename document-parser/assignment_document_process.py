"""VI-01 assignment-only sparse OCR and mixed-page coverage.

Frozen document OCR modules and their published hashes remain unchanged.
Every result remains a candidate for review, never a verified transcription.
"""
import csv
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

CORE=Path(__file__).with_name('ocr_v2')
sys.path.insert(0,str(CORE))
from ocr_image import admitted_image
from ocr_pdf import raster_size,render_page
from ocr_orientation import recognize,rotate_raster,restore_coordinates
from ocr_result import result_from_tsv
from ocr_mixed_process import layer_text,ENGINE,emit

REASONS={'corrupt','encrypted','unsupported_content','resource_limit','ocr_timeout','internal_failure'}


def sparse_raster(image,width,height,index):
    try:
        return recognize(image,width,height,index)
    except ValueError as error:
        if str(error)!='orientation_unavailable':raise
    # A short answer may not contain enough characters for OSD. Compare only
    # four orthogonal orientations under one fixed remaining time budget.
    deadline=time.monotonic()+8
    candidates=[]
    with tempfile.TemporaryDirectory(prefix='assignment-sparse-') as temporary:
        for angle in (0,90,180,270):
            left=deadline-time.monotonic()
            if left<=0:raise subprocess.TimeoutExpired('assignment-sparse',8)
            raster=rotate_raster(image,Path(temporary)/f'r{angle}.png',angle,width,height)
            prefix=Path(temporary)/f't{angle}'
            child=subprocess.run(['tesseract',str(raster),str(prefix),'--oem','1','--psm','6',
                '-l','chi_sim+eng','--dpi','200','txt','tsv'],capture_output=True,timeout=left)
            if child.returncode:raise ValueError('resource_limit' if child.returncode==-9 else 'internal_failure')
            if prefix.with_suffix('.txt').stat().st_size>2097152 or prefix.with_suffix('.tsv').stat().st_size>8388608:
                raise ValueError('resource_limit')
            text=prefix.with_suffix('.txt').read_text(encoding='utf8')
            tsv=prefix.with_suffix('.tsv').read_text(encoding='utf8')
            words=[r for r in csv.DictReader(io.StringIO(tsv),delimiter='\t') if r.get('level')=='5' and r.get('text','').strip()]
            length=sum(len(r['text']) for r in words)
            score=sum(max(0,float(r['conf']))*len(r['text']) for r in words)/max(1,length)
            candidates.append((score,length,-angle,dict(page=index+1,width=width,height=height,
                rotation_applied=angle,orientation_confidence=0,text=text,tsv=tsv)))
    best=max(candidates,key=lambda c:(c[0],c[1],c[2]))
    if best[1]==0 or best[0]<40:raise ValueError('unsupported_content')
    return best[3]


def converted(source):
    result=result_from_tsv([source['tsv']],[source['text']])
    return restore_coordinates(result,[source])


def process_page(path,index):
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    with pdfium.PdfDocument(path) as document:
        page=document[index]
        try:
            width,height=raster_size(*page.get_size())
            # A form can conceal further image content beyond traversal limits;
            # conservatively rasterize any non-text object instead of dropping it.
            graphical=any(obj.type!=raw.FPDF_PAGEOBJ_TEXT for obj in page.get_objects(max_depth=15))
            textpage=page.get_textpage()
            try:text=layer_text(textpage)
            finally:textpage.close()
        finally:page.close()
    if text is not None and not graphical:
        return dict(status='needs_review',engine=ENGINE,body=text,quality='acceptable_candidate',
            pages=[dict(page=1,width=width,height=height,source='text_layer',rotation_applied=0,
                char_start=0,char_end=len(text),words=[])])
    with tempfile.TemporaryDirectory(prefix='assignment-page-') as tmp:
        image=Path(tmp)/'page.ppm';width,height=render_page(path,index,image)
        return converted(sparse_raster(image,width,height,index))


def process(path):
    import pypdfium2 as pdfium
    data=Path(path).read_bytes()
    if not 0<len(data)<=10485760:raise ValueError('resource_limit')
    if not data.startswith(b'%PDF-'):
        pixels,(width,height)=admitted_image(data)
        with tempfile.TemporaryDirectory(prefix='assignment-image-') as tmp:
            image=Path(tmp)/'image';image.write_bytes(pixels)
            return converted(sparse_raster(image,width,height,0))
    with pdfium.PdfDocument(data) as document:
        count=len(document)
        if not 1<=count<=100:raise ValueError('resource_limit')
        for page in document:
            try:raster_size(*page.get_size())
            finally:page.close()
    deadline=time.monotonic()+180
    result=dict(status='needs_review',engine=ENGINE,body='',quality='acceptable_candidate',pages=[])
    size=words=0
    for index in range(count):
        left=deadline-time.monotonic()
        if left<=0:raise subprocess.TimeoutExpired('assignment-pdf',180)
        with tempfile.TemporaryFile() as output:
            child=subprocess.run([sys.executable,'-B',__file__,'--page',str(path),str(index)],
                stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.DEVNULL,timeout=min(15,left))
            if output.tell()>8388608:raise ValueError('resource_limit')
            if child.returncode==-9:raise ValueError('resource_limit')
            output.seek(0);value=json.load(output)
        if child.returncode or value.get('status')!='needs_review':
            raise ValueError(value.get('reason','internal_failure'))
        text=value['body'];start=len(result['body'])+(2 if index else 0)
        size+=len(text.encode())+(2 if index else 0)
        page=value['pages'][0];words+=len(page['words'])
        if size>2097152 or words>100000:raise ValueError('resource_limit')
        page.update(page=index+1,char_start=start,char_end=start+len(text))
        for word in page['words']:
            word['char_start']+=start;word['char_end']+=start
        result['pages'].append(page);result['body']+=('\n\n' if index else '')+text
        if value['quality']=='low_quality':result['quality']='low_quality'
    return result


def main():
    try:
        result=process_page(sys.argv[2],int(sys.argv[3])) if sys.argv[1]=='--page' else process(sys.argv[1])
        emit(result);return 0
    except subprocess.TimeoutExpired:reason='ocr_timeout'
    except MemoryError:reason='resource_limit'
    except ValueError as error:
        reason=str(error) if str(error) in REASONS else (
            'resource_limit' if str(error) in ('page_pixel_limit','output_limit') else
            'corrupt' if str(error)=='image_corrupt' else 'unsupported_content')
    except Exception as error:
        import pypdfium2 as pdfium
        import pypdfium2.raw as raw
        if isinstance(error,pdfium.PdfiumError):
            reason='encrypted' if error.err_code==raw.FPDF_ERR_PASSWORD else 'corrupt'
        else:reason='internal_failure'
    emit(dict(status='failed',reason=reason));return 1


if __name__=='__main__':sys.exit(main())
