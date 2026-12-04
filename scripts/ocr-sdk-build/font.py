"""Fixed FreeType source build and real public ABI check; no network."""
import ctypes
import os
from pathlib import Path
import shutil
import subprocess
from common import digest, extract, write_json


def build_font(profile, item, usage):
    settings = profile['freetype_override']
    source = Path('/build/font-source')
    extract('/inputs/' + item['file'], source, profile['archive_limits'], usage)
    tree = source / ('freetype-' + settings['version'])
    output = Path('/build/font-objects')
    prefix = Path(settings['prefix'])
    subprocess.run(['cmake','-S',str(tree),'-B',str(output),'-DCMAKE_INSTALL_PREFIX='+str(prefix),
        *settings['flags']],check=True)
    subprocess.run(['cmake','--build',str(output),'--parallel','1'],check=True)
    subprocess.run(['cmake','--install',str(output)],check=True)
    library = (prefix / 'lib/libfreetype.so.6').resolve()
    if not library.is_relative_to(prefix) or not 0 < library.stat().st_size <= profile['maximum_library_bytes']:
        raise ValueError('Invalid font artifact')
    api = ctypes.CDLL(str(library))
    handle = ctypes.c_void_p()
    api.FT_Init_FreeType.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
    api.FT_Init_FreeType.restype = ctypes.c_int
    if api.FT_Init_FreeType(ctypes.byref(handle)) != 0:
        raise ValueError('FreeType initialization failed')
    major, minor, patch = ctypes.c_int(), ctypes.c_int(), ctypes.c_int()
    api.FT_Library_Version.argtypes = [ctypes.c_void_p,*[ctypes.POINTER(ctypes.c_int)]*3]
    api.FT_Library_Version(handle,ctypes.byref(major),ctypes.byref(minor),ctypes.byref(patch))
    api.FT_Done_FreeType.argtypes=[ctypes.c_void_p]
    api.FT_Done_FreeType(handle)
    version = f'{major.value}.{minor.value}.{patch.value}'
    if version != settings['version']:
        raise ValueError('Incorrect font runtime version')
    os.environ['PKG_CONFIG_PATH'] = str(prefix / 'lib/pkgconfig')
    actual_prefix = subprocess.run(['pkg-config','--variable=prefix','freetype2'],check=True,capture_output=True,text=True).stdout.strip()
    if actual_prefix != str(prefix):
        raise ValueError('SDK would select a different FreeType')
    dynamic = subprocess.run(['readelf','-d',str(library)],check=True,capture_output=True,text=True).stdout
    if 'Shared library: [libz.so.1]' not in dynamic:
        raise ValueError('FreeType must use system zlib')
    target = Path('/result')
    shutil.copyfile(library,target/'libfreetype.so.6')
    shutil.copyfile(output/'CMakeCache.txt',target/'font-cmake-cache.txt')
    shutil.copyfile(tree/'docs/FTL.TXT',target/'font-LICENSE.txt')
    (target/'font-dynamic.txt').write_text(dynamic,encoding='utf-8')
    result = dict(scope='仅FreeType源码组件，非SDK/安全或质量整体验收',exit_code=0,version=version,
        source_sha256=item['sha256'],library_sha256=digest(library),library_bytes=library.stat().st_size,
        configured_flags=settings['flags'],pkg_config_prefix=actual_prefix)
    write_json(target/'font-result.json',result)
    return result
