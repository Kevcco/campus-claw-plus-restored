"""Real signed-package installation and non-root FreeType ABI probe."""
import ctypes
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    profile = json.loads(Path('/profile.json').read_text(encoding='utf-8'))
    assert profile['status'] == 'frozen-isolated-font-package' and not profile['runtime_activation']
    settings = profile['installation_probe']
    if sys.argv[1:] == ['install']:
        directory = Path('/packages')
        key = directory/'campus-ocr-font-20261119.rsa.pub'
        local = directory/'freetype-2.15.0-r0.apk'
        expected = {key.name,local.name,*[item['file'] for item in settings['official_inputs']]}
        assert {p.name for p in directory.iterdir()} == expected
        assert digest(key) == settings['public_key_sha256']
        assert digest(local) == settings['package_sha256']
        for item in settings['official_inputs']:
            path = directory/item['file']
            assert path.stat().st_size == item['bytes'] and digest(path) == item['sha256']
        shutil.copyfile(key,Path('/etc/apk/keys')/key.name)
        subprocess.run(['apk','add','--no-network',*[str(directory/name) for name in sorted(expected) if name.endswith('.apk')]],check=True)
        shutil.rmtree(directory)
        return
    assert sys.argv[1:] == ['probe']
    import os
    assert os.getuid() == 65532
    library = Path('/usr/lib/libfreetype.so.6')
    assert digest(library) == profile['library_sha256']
    records = Path('/lib/apk/db/installed').read_text().split('\n\n')
    font = [block for block in records if '\nP:freetype\n' in '\n'+block+'\n']
    assert len(font) == 1 and '\nV:2.15.0-r0\n' in '\n'+font[0]+'\n'
    api = ctypes.CDLL(str(library))
    handle = ctypes.c_void_p()
    api.FT_Init_FreeType.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
    api.FT_Init_FreeType.restype = ctypes.c_int
    assert api.FT_Init_FreeType(ctypes.byref(handle)) == 0
    parts = [ctypes.c_int() for _ in range(3)]
    api.FT_Library_Version.argtypes = [ctypes.c_void_p,*[ctypes.POINTER(ctypes.c_int)]*3]
    api.FT_Library_Version(handle,*[ctypes.byref(p) for p in parts])
    api.FT_Done_FreeType.argtypes = [ctypes.c_void_p]
    api.FT_Done_FreeType(handle)
    version = '.'.join(str(p.value) for p in parts)
    assert version == '2.15.0'
    print(json.dumps(dict(scope='仅字体真实安装/包数据库/非root装载，不是SDK/OCR验收',exit_code=0,
        uid=os.getuid(),runtime_version=version,installed_package='freetype-2.15.0-r0',
        library_sha256=digest(library),old_font_package_present=False),ensure_ascii=False))


if __name__ == '__main__':
    main()
