"""Development-only OSD/PSM6 experiment; no gold, network or new dependency."""
import ctypes as C
import re
from pathlib import Path
import subprocess
import tempfile
import time


def rotate_raster(source, target, degrees, width, height):
    if degrees == 0:
        return source
    lib = C.CDLL('libleptonica.so.6')
    lib.pixRead.argtypes, lib.pixRead.restype = [C.c_char_p], C.c_void_p
    lib.pixRotateOrth.argtypes, lib.pixRotateOrth.restype = [C.c_void_p, C.c_int], C.c_void_p
    lib.pixDestroy.argtypes, lib.pixDestroy.restype = [C.POINTER(C.c_void_p)], None
    lib.pixGetWidth.argtypes, lib.pixGetWidth.restype = [C.c_void_p], C.c_int
    lib.pixGetHeight.argtypes, lib.pixGetHeight.restype = [C.c_void_p], C.c_int
    lib.pixWritePng.argtypes, lib.pixWritePng.restype = [C.c_char_p, C.c_void_p, C.c_float], C.c_int
    original, rotated = C.c_void_p(), C.c_void_p()
    try:
        original = C.c_void_p(lib.pixRead(str(source).encode()))
        if not original or (lib.pixGetWidth(original), lib.pixGetHeight(original)) != (width, height):
            raise ValueError('image_corrupt')
        rotated = C.c_void_p(lib.pixRotateOrth(original, degrees // 90))
        wanted = (height, width) if degrees in (90, 270) else (width, height)
        if not rotated or (lib.pixGetWidth(rotated), lib.pixGetHeight(rotated)) != wanted:
            raise ValueError('image_corrupt')
        if lib.pixWritePng(str(target).encode(), rotated, 0.0) != 0:
            raise ValueError('resource_limit')
        return target
    finally:
        if rotated:
            lib.pixDestroy(C.byref(rotated))
        if original:
            lib.pixDestroy(C.byref(original))


def recognize(image, width, height, index):
    started = time.monotonic()
    osd = subprocess.run(['tesseract', str(image), 'stdout', '--psm', '0', '-l', 'osd', '--dpi', '200'],
                         capture_output=True, timeout=3)
    if osd.returncode != 0 or len(osd.stdout) > 8192:
        raise ValueError('orientation_unavailable')
    raw = osd.stdout.decode('ascii', errors='strict')
    angle = re.findall(r'^Rotate: (0|90|180|270)$', raw, re.M)
    confidence = re.findall(r'^Orientation confidence: (\d+(?:\.\d+)?)$', raw, re.M)
    if len(angle) != 1 or len(confidence) != 1:
        raise ValueError('orientation_unavailable')
    rotation = int(angle[0])
    scripts = re.findall(r'^Script: ([A-Za-z_]+)$', raw, re.M)
    language = 'chi_sim' if scripts == ['Han'] else 'chi_sim+eng'
    with tempfile.TemporaryDirectory(prefix='ocr-oriented-') as temporary:
        raster = rotate_raster(image, Path(temporary) / 'upright.png', rotation, width, height)
        remaining = 15 - (time.monotonic() - started)
        if remaining <= 0:
            raise subprocess.TimeoutExpired('oriented-ocr', 15)
        prefix = Path(temporary) / 'result'
        child = subprocess.run(['tesseract', str(raster), str(prefix), '--oem', '1', '--psm', '6',
                                '-l', language, '--dpi', '200', 'txt', 'tsv'],
                               capture_output=True, timeout=remaining)
        if child.returncode != 0:
            raise ValueError('resource_limit' if child.returncode == -9 else 'ocr_engine_failure')
        if prefix.with_suffix('.txt').stat().st_size > 2097152 or prefix.with_suffix('.tsv').stat().st_size > 8388608:
            raise ValueError('output_limit')
        return dict(page=index + 1, width=width, height=height, rotation_applied=rotation,
                    orientation_confidence=float(confidence[0]),
                    text=prefix.with_suffix('.txt').read_text(encoding='utf-8'),
                    tsv=prefix.with_suffix('.tsv').read_text(encoding='utf-8'),
                    elapsed_ms=round((time.monotonic() - started) * 1000),
                    peak_bytes=int(Path('/sys/fs/cgroup/memory.peak').read_text()))


def original_box(box, rotation):
    x0, y0, x1, y1 = box
    if rotation == 90:
        return [y0, 1-x1, y1, 1-x0]
    if rotation == 180:
        return [1-x1, 1-y1, 1-x0, 1-y0]
    if rotation == 270:
        return [1-y1, x0, 1-y0, x1]
    return list(box)


def restore_coordinates(result, source_pages):
    for page, source in zip(result['pages'], source_pages, strict=True):
        rotation = source['rotation_applied']
        expected = (source['height'], source['width']) if rotation in (90, 270) else (source['width'], source['height'])
        if (page['width'], page['height']) != expected:
            raise ValueError('image_corrupt')
        for word in page['words']:
            word['bbox'] = original_box(word['bbox'], rotation)
        page.update(width=source['width'], height=source['height'], rotation_applied=rotation)
        if source['orientation_confidence'] < 7:
            result['quality'] = 'low_quality'
    return result
