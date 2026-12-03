"""VI-01 real native OCR regression; synthetic fixtures, never grading quality."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

class AssignmentVisualInput(unittest.TestCase):
    def read(self,name):
        child=subprocess.run([sys.executable,'-B','/app/assignment_document_process.py','/inputs/'+name],
            capture_output=True,timeout=40)
        result=json.loads(child.stdout)
        self.assertEqual(child.returncode,0,result)
        self.assertEqual(result['status'],'needs_review')
        return result

    def test_clear_rotated_jpeg_and_scan_keep_answer_candidate(self):
        for name in ('printed-chinese.png','printed-chinese.jpg','rotated-90.png','scan.pdf','incorrect-work.png'):
            with self.subTest(name=name):
                result=self.read(name)
                self.assertIn('376',result['body'])
                self.assertEqual(len(result['pages']),1)
                self.assertEqual(result['quality'],'low_quality')
                for word in result['pages'][0]['words']:
                    self.assertEqual(result['body'][word['char_start']:word['char_end']],word['text'])
                    self.assertTrue(all(0<=v<=1 for v in word['bbox']))

    def test_native_text_preserved_and_mixed_pages_covered(self):
        native=self.read('text-layer.pdf')
        self.assertEqual(native['body'],'The answer is 42. Show each step clearly.')
        mixed=self.read('mixed-two-pages.pdf')
        self.assertEqual([p['page'] for p in mixed['pages']],[1,2])
        self.assertEqual([p['source'] for p in mixed['pages']],['text_layer','ocr'])
        self.assertIn('376',mixed['body'])

    def test_text_header_does_not_hide_image_answer(self):
        result=self.read('same-page-mixed.pdf')
        self.assertEqual(result['pages'][0]['source'],'ocr')
        self.assertIn('376',result['body'])

    def test_blank_is_unreadable_not_corrupt(self):
        child=subprocess.run([sys.executable,'-B','/app/assignment_document_process.py','/inputs/blank.png'],capture_output=True,timeout=15)
        self.assertEqual(child.returncode,1)
        self.assertEqual(json.loads(child.stdout),{'status':'failed','reason':'unsupported_content'})

if __name__=='__main__':unittest.main()
