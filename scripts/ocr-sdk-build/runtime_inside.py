"""Install only frozen public inputs, then probe the actual non-root payload."""
import base64
import csv
import ctypes
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import zipfile


def digest(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def save(path,value):
    Path(path).write_bytes((json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode())


def main():
    profile=json.loads(Path('/opt/native-provenance/runtime.json').read_text(encoding='utf-8'))
    assert profile['status']=='frozen-source-runtime-candidate' and not profile['runtime_activation']
    assert len(profile['official_packages'])==52
    if sys.argv[1:]==['install']:
        directory=Path('/packages')
        names={i['file'] for i in profile['official_packages']}|{'freetype-2.15.0-r0.apk','campus-ocr-font-20261119.rsa.pub'}
        assert {p.name for p in directory.iterdir()}==names
        for item in profile['official_packages']:
            path=directory/item['file']
            assert digest(path)==item['sha256'] and path.stat().st_size==item['bytes']
        public=directory/'campus-ocr-font-20261119.rsa.pub'
        assert digest(public)==profile['local_font']['public_key_sha256']
        assert digest(directory/'freetype-2.15.0-r0.apk')==profile['local_font']['package_sha256']
        shutil.copyfile(public,Path('/etc/apk/keys')/public.name)
        subprocess.run(['apk','add','--no-network',*[str(directory/n) for n in sorted(names) if n.endswith('.apk')]],check=True)
        native=Path('/native/libpdfium.so')
        assert digest(native)==profile['sdk_library_sha256'] and native.stat().st_size==profile['sdk_library_bytes']
        assert digest('/opt/native-provenance/sdk-profile.json')==profile['sdk_profile_sha256']
        assert digest('/opt/native-provenance/sdk-result.json')==profile['sdk_build_result_sha256']
        assert digest('/opt/native-provenance/sdk-run.json')==profile['sdk_run_results_sha256']
        assert digest('/opt/native-provenance/process-supervision.json')==profile['process_supervision']['sha256']
        wheel=Path('/wrapper/pdfium.whl')
        assert digest(wheel)==profile['wrapper']['sha256']
        target=Path('/opt/pdfium')
        allowed={'pypdfium2','pypdfium2_raw','pypdfium2_cfg','pypdfium2_cli','pypdfium2-5.15.2.dist-info'}
        total=0
        with zipfile.ZipFile(wheel) as archive:
            assert len(archive.infolist())<1000
            for item in archive.infolist():
                name=PurePosixPath(item.filename)
                assert not name.is_absolute() and '..' not in name.parts and '\\' not in item.filename
                assert (item.external_attr>>16)&0o170000 != 0o120000
                total+=item.file_size
                assert total<=64<<20
                if name.parts[0]=='pypdfium2.libs' or item.filename=='pypdfium2_raw/libpdfium.so': continue
                assert name.parts[0] in allowed
                if item.is_dir() or item.filename.endswith('.dist-info/RECORD'): continue
                assert not item.filename.endswith(('.so','.dll','.dylib'))
                destination=target/item.filename
                assert destination.resolve().is_relative_to(target)
                destination.parent.mkdir(parents=True,exist_ok=True)
                destination.write_bytes(archive.read(item))
        shutil.copyfile(native,target/'pypdfium2_raw/libpdfium.so')
        installer=target/'pypdfium2-5.15.2.dist-info/INSTALLER'
        installer.write_bytes(b'CampusClawPlus explicit source SDK assembly\n')
        record=installer.with_name('RECORD')
        with record.open('w',encoding='utf-8',newline='') as output:
            writer=csv.writer(output)
            for path in sorted(target.rglob('*')):
                if not path.is_file() or path==record: continue
                body=path.read_bytes()
                encoded=base64.urlsafe_b64encode(hashlib.sha256(body).digest()).rstrip(b'=').decode()
                writer.writerow([path.relative_to(target).as_posix(),'sha256='+encoded,len(body)])
            writer.writerow([record.relative_to(target).as_posix(),'',''])
        os.chmod('/usr/local/bin/tesseract',0o755)
        # Only image-owned installation inputs and pip bootstrap are removed.
        for path in ['/packages','/native','/wrapper','/usr/local/lib/python3.14/ensurepip']:
            shutil.rmtree(path)
        site=Path('/usr/local/lib/python3.14/site-packages')
        for path in site.glob('pip*'):
            if path.is_dir(): shutil.rmtree(path)
        for path in Path('/usr/local/bin').glob('pip*'): path.unlink()
        return
    assert sys.argv[1:]==['verify'] and os.getuid()==65532
    assert digest('/opt/pdfium/pypdfium2_raw/libpdfium.so')==profile['sdk_library_sha256']
    assert digest('/usr/lib/libfreetype.so.6')==profile['font_library_sha256']
    assert not Path('/opt/pdfium/pypdfium2.libs').exists()
    assert not Path('/usr/lib/libopenjp2.so.7').exists()
    for name,expected in profile['code_files'].items(): assert digest(Path('/app')/name)==expected
    for name,item in profile['native_payload'].items():
        if name=='bin/tesseract': path=Path('/usr/local/bin/tesseract')
        elif name.startswith('tessdata/'): path=Path('/opt')/name
        elif name.startswith('licenses/'): path=Path('/usr/share/licenses/source-native')/Path(name).name
        else: raise AssertionError('Undeclared native payload')
        assert digest(path)==item['sha256'] and path.stat().st_size==item['bytes']
    records=Path('/lib/apk/db/installed').read_text().split('\n\n')
    font=[r for r in records if '\nP:freetype\n' in '\n'+r+'\n']
    assert len(font)==1 and '\nV:2.15.0-r0\n' in '\n'+font[0]+'\n'
    api=ctypes.CDLL('/usr/lib/libfreetype.so.6')
    handle=ctypes.c_void_p()
    api.FT_Init_FreeType.argtypes=[ctypes.POINTER(ctypes.c_void_p)]
    api.FT_Init_FreeType.restype=ctypes.c_int
    assert api.FT_Init_FreeType(ctypes.byref(handle))==0
    parts=[ctypes.c_int() for _ in range(3)]
    api.FT_Library_Version.argtypes=[ctypes.c_void_p,*[ctypes.POINTER(ctypes.c_int)]*3]
    api.FT_Library_Version(handle,*[ctypes.byref(part) for part in parts])
    api.FT_Done_FreeType.argtypes=[ctypes.c_void_p]
    api.FT_Done_FreeType(handle)
    font_version='.'.join(str(p.value) for p in parts)
    assert font_version==profile['font_version']
    import pypdfium2 as pdfium
    numeric_version='.'.join(str(getattr(pdfium.PDFIUM_INFO,key)) for key in ['major','minor','build','patch'])
    assert numeric_version==profile['sdk_version']
    assert str(pdfium.PYPDFIUM_INFO)=='5.15.2'
    document=pdfium.PdfDocument.new()
    page=document.new_page(72,72)
    bitmap=page.render(scale=1,may_draw_forms=False,draw_annots=False)
    assert bitmap.width==72 and bitmap.height==72
    bitmap.close();page.close();document.close()
    ldd=subprocess.run(['ldd','/opt/pdfium/pypdfium2_raw/libpdfium.so'],capture_output=True,text=True,check=True).stdout
    assert 'not found' not in ldd and 'libopenjp2' not in ldd and 'libfreetype.so.6' in ldd
    engine=subprocess.run(['tesseract','--version'],capture_output=True,text=True,check=True)
    assert 'tesseract 5.5.4' in engine.stdout+engine.stderr
    print(json.dumps(dict(scope='仅准确源码SDK原生载荷实际装载/空页栅格，不是OCR质量或安全整体验收',exit_code=0,
        uid=os.getuid(),sdk_version=numeric_version,sdk_display=str(pdfium.PDFIUM_INFO),wrapper_version=str(pdfium.PYPDFIUM_INFO),
        sdk_sha256=profile['sdk_library_sha256'],freetype_version=font_version,ldd=ldd,
        code_files=len(profile['code_files']),native_payload_files=len(profile['native_payload'])),ensure_ascii=False))


if __name__=='__main__': main()
