"""Network-free, subprocess-bounded page derivatives. Originals never change."""
import base64
import binascii
import ctypes as C
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import zlib

sys.path.insert(0,str(Path(__file__).with_name('ocr_v2')))
from ocr_image import admitted_image

def png(width,height,rows):
    def chunk(kind,data):
        return struct.pack('>I',len(data))+kind+data+struct.pack('>I',binascii.crc32(kind+data))
    compressor=zlib.compressobj(6);parts=[]
    for row in rows:parts.append(compressor.compress(b'\0'+row))
    parts.append(compressor.flush())
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,2,0,0,0))+chunk(b'IDAT',b''.join(parts))+chunk(b'IEND',b'')

def dimensions(w,h):
    if not all(math.isfinite(v) and v>0 for v in (w,h)) or max(w,h)>200*min(w,h):raise ValueError('resource_limit')
    scale=min(200/72,math.sqrt(1_990_000/(w*h)),9999/max(w,h))
    return scale

def visual_image_bytes(data):
    """Locate JPEG EOI structurally, never by searching opaque APP/scan bytes.

    Some phone sharing applications append a short trailer. Only the derived
    view omits it. The frozen admission still validates the entire JPEG core.
    Do not interpret a second document or silently recover a truncated scan.
    """
    if not data.startswith(b'\xff\xd8\xff'):
        return data
    offset=2
    while offset<len(data):
        if data[offset]!=255:raise ValueError('image_corrupt')
        while offset<len(data) and data[offset]==255:offset+=1
        if offset>=len(data):raise ValueError('image_corrupt')
        marker=data[offset];offset+=1
        if marker==0xD9:
            trailer=data[offset:]
            if len(trailer)>4096 or any(magic in trailer for magic in (b'\xff\xd8\xff',b'\x89PNG\r\n\x1a\n',b'%PDF-',b'PK\x03\x04')):
                raise ValueError('image_corrupt')
            return data[:offset]
        if marker in (0,0xD8) or 0xD0<=marker<=0xD7 or offset+2>len(data):raise ValueError('image_corrupt')
        size=int.from_bytes(data[offset:offset+2],'big')
        if size<2 or offset+size>len(data):raise ValueError('image_corrupt')
        offset+=size
        if marker==0xDA:
            while offset<len(data):
                if data[offset]!=255:
                    offset+=1;continue
                next_byte=offset+1
                while next_byte<len(data) and data[next_byte]==255:next_byte+=1
                if next_byte>=len(data):raise ValueError('image_corrupt')
                if data[next_byte]==0 or 0xD0<=data[next_byte]<=0xD7:offset=next_byte+1
                else:break
    raise ValueError('image_corrupt')

def image_page(path):
    # Header/CRC admission before native allocation; encoded orientation retained.
    pixels,(w,h)=admitted_image(visual_image_bytes(Path(path).read_bytes()))
    if w*h>12_000_000:raise ValueError('resource_limit')
    temporary=tempfile.TemporaryDirectory(prefix='visual-image-')
    clean=Path(temporary.name)/'image'
    clean.write_bytes(pixels)
    lib=C.CDLL('libleptonica.so.6')
    for name,args,result in [('pixRead',[C.c_char_p],C.c_void_p),('pixConvertTo32',[C.c_void_p],C.c_void_p),('pixScale',[C.c_void_p,C.c_float,C.c_float],C.c_void_p),('pixGetData',[C.c_void_p],C.POINTER(C.c_uint32)),('pixGetWpl',[C.c_void_p],C.c_int),('pixGetWidth',[C.c_void_p],C.c_int),('pixGetHeight',[C.c_void_p],C.c_int),('pixDestroy',[C.POINTER(C.c_void_p)],None)]:
        fn=getattr(lib,name);fn.argtypes=args;fn.restype=result
    pointers=[]
    try:
        def hold(value):
            if not value:raise ValueError('corrupt')
            p=C.c_void_p(value);pointers.append(p);return p
        original=hold(lib.pixRead(str(clean).encode()));rgb=hold(lib.pixConvertTo32(original))
        scale=min(1,dimensions(w,h));scaled=hold(lib.pixScale(rgb,scale,scale))
        width,height=lib.pixGetWidth(scaled),lib.pixGetHeight(scaled)
        if not 1<=width*height<=2_000_000:raise ValueError('resource_limit')
        data,stride=lib.pixGetData(scaled),lib.pixGetWpl(scaled)
        rows=(b''.join(struct.pack('>I',data[y*stride+x])[:3] for x in range(width)) for y in range(height))
        return record(1,w,h,width,height,png(width,height,rows))
    finally:
        for pointer in reversed(pointers):lib.pixDestroy(C.byref(pointer))
        temporary.cleanup()

def record(index,ow,oh,w,h,data,text_only=False):
    return dict(page=index,original_width=ow,original_height=oh,width=w,height=h,
                sha256=hashlib.sha256(data).hexdigest(),png_base64=base64.b64encode(data).decode(),text_only=text_only)

def render(path):
    data=Path(path).read_bytes()
    if not 1<=len(data)<=4*1024*1024:raise ValueError('resource_limit')
    if not data.startswith(b'%PDF-'):return [image_page(path)]
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    with pdfium.PdfDocument(data) as document:
        if not 1<=len(document)<=12:raise ValueError('resource_limit')
        pages=[]
        for index in range(len(document)):
            page=document[index]
            try:
                ow,oh=page.get_size();scale=dimensions(ow,oh)
                bitmap=page.render(scale=scale,may_draw_forms=False,force_bitmap_format=raw.FPDFBitmap_BGR,rev_byteorder=True,draw_annots=False)
                try:
                    w,h=bitmap.width,bitmap.height
                    if w*h>2_000_000:raise ValueError('resource_limit')
                    rows=(bytes(bitmap.buffer[y*bitmap.stride:y*bitmap.stride+w*3]) for y in range(h))
                    objects=list(page.get_objects(max_depth=15))
                    text_only=bool(objects) and all(obj.type==raw.FPDF_PAGEOBJ_TEXT for obj in objects)
                    pages.append(record(index+1,ow,oh,w,h,png(w,h,rows),text_only))
                finally:bitmap.close()
            finally:page.close()
        return pages

if __name__=='__main__':
    try:
        value=dict(status='needs_review',pages=render(sys.argv[1]))
        output=json.dumps(value)
        if len(output)>8_000_000:raise ValueError('resource_limit')
        print(output)
    except Exception as error:
        reason='resource_limit' if str(error)=='resource_limit' else 'corrupt'
        print(json.dumps(dict(status='failed',reason=reason)))
        sys.exit(1)
