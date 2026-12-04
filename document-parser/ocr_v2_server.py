"""Explicit selected OCR component; default server/Compose do not install it."""
from functools import partial
import hashlib
from pathlib import Path
import subprocess
from ocr_server import OCRServer, recognize_child, oom_kills, configure_subreaper

CORE = Path(__file__).with_name('ocr_v2')
MODELS = {
    'eng.traineddata': '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
    'chi_sim.traineddata': 'a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730',
    'osd.traineddata': '9cf5d576fcc47564f11265841e5ca839001e7e6f38ff7f7aacf46d15a96b00ff',
}
CORE_DIGESTS = {'ocr_image.py': '70c48d31b85145b949ae6381f83d44756469e0457def7e37918aa7d77578a21b', 'ocr_orientation.py': '5a7adfb5128e516429d26e3329512cdf0cf2bc9eb953805fa0ba2fedc365fec1', 'ocr_pdf.py': '53b657c8b03498b8e9eaff83bb6edbf8c404ea46e36ebe70b7074d9acbaf426f', 'ocr_process.py': '6e84aaa539989c300a324f902013eb731b8622046cb9b2c0f78b6d654bd929cd', 'ocr_result.py': '48606fdf316c705c926544e406c0404e0cdc12f31a2bffae95d482a5454a70da'}


def verified_file(path, expected, limit):
    if not path.is_file() or not 0 < path.stat().st_size <= limit:
        raise ValueError('OCR component unavailable')
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(65536), b''):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        raise ValueError('OCR component unavailable')


def verify_component():
    if oom_kills() is None:
        raise ValueError('OCR component unavailable')
    configure_subreaper()
    if set(p.name for p in CORE.iterdir() if p.is_file()) != set(CORE_DIGESTS):
        raise ValueError('OCR component unavailable')
    for name, digest in CORE_DIGESTS.items():
        verified_file(CORE/name, digest, 1048576)
    for name, digest in MODELS.items():
        verified_file(Path('/opt/tessdata')/name, digest, 16777216)
    version = subprocess.run(['/usr/local/bin/tesseract', '--version'], capture_output=True, timeout=2)
    if version.returncode or version.stdout.splitlines()[:1] != [b'tesseract 5.5.4']:
        raise ValueError('OCR component unavailable')
    import pypdfium2
    if str(pypdfium2.PYPDFIUM_INFO) != '5.15.2' or str(pypdfium2.PDFIUM_INFO) != '159.0.8149.0@sourcebuild-native':
        raise ValueError('OCR component unavailable')


class SelectedOCRServer(OCRServer):
    def __init__(self, address, token):
        verify_component()
        super().__init__(address, token, recognize=partial(recognize_child,
                         processor=Path(__file__).with_name('ocr_mixed_process.py'), clean_environment=True))
