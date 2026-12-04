"""DI-SC-03/04/06/14: exercise real formats with a PDF import denial."""
import json
import subprocess
import sys
import unittest


PREAMBLE = r'''
import importlib.abc,json,sys
from pathlib import Path
sys.path.insert(0,'/app')
class DenyPDF(importlib.abc.MetaPathFinder):
    def find_spec(self,fullname,path=None,target=None):
        if fullname=='pypdf' or fullname.startswith('pypdf.'):
            raise ImportError('PDF dependency deliberately unavailable in format guard')
denial=DenyPDF()
sys.meta_path.insert(0,denial)
import core
root=Path('/tests/testdata/acceptance-v1')
cases=json.loads((root/'manifest.json').read_bytes())['cases']
assert not any(n=='pypdf' or n.startswith('pypdf.') for n in sys.modules)
'''


class FormatImports(unittest.TestCase):
    def run_probe(self, source):
        result = subprocess.run([sys.executable, '-B', '-I', '-c', PREAMBLE + source],
                                capture_output=True, timeout=10, check=False)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        self.assertEqual(result.stdout, b'')
        self.assertEqual(result.stderr, b'')

    def test_docx_without_pdf_dependency(self):
        self.run_probe(r'''
case=next(c for c in cases if c['format']=='docx')
result=core.extract((root/case['file']).read_bytes(),'docx')
assert result['status']=='ready' and result['locations'] and result['body']
assert not any(n=='pypdf' or n.startswith('pypdf.') for n in sys.modules)
''')

    def test_corrupt_docx_without_pdf_exception_types(self):
        self.run_probe(r'''
assert core.extract(b'PKcorrupt','docx')=={'status':'failed','failure_reason':'corrupt'}
assert not any(n=='pypdf' or n.startswith('pypdf.') for n in sys.modules)
''')

    def test_pdf_requires_real_library_and_preserves_error_mapping(self):
        self.run_probe(r'''
case=next(c for c in cases if c['format']=='pdf')
source=(root/case['file']).read_bytes()
try:
    core.extract(source,'pdf')
except ImportError:
    pass
else:
    raise AssertionError('PDF silently bypassed its unavailable dependency')
sys.meta_path.remove(denial)
import pypdf
assert pypdf.__version__=='7.0.1'
assert core.extract(source,'pdf')['status']=='ready'
assert core.extract(b'%PDF-1.7\n%%EOF','pdf')=={'status':'failed','failure_reason':'corrupt'}
encrypted=Path('/tests/testdata/development/aes-empty-password.pdf').read_bytes()
assert core.extract(encrypted,'pdf')=={'status':'failed','failure_reason':'encrypted'}
''')


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(FormatImports)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({'exit_code': 0 if result.wasSuccessful() else 1,
                      'groups': result.testsRun, 'scope': 'real isolated format imports and PDF mapping'}))
    sys.exit(0 if result.wasSuccessful() else 1)
