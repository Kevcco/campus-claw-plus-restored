"""DI-SC-20: public flat citation, exact provenance, and rejected wrapper/corruption."""
import ast
import copy
import unittest
from pathlib import Path
from semantic_browser_citation import document_citation


class CitationTests(unittest.TestCase):
    def test_flat_citation_and_every_provenance_boundary(self):
        source = '课程😀原文'
        item = {'document_id': '49', 'chunk_id': '206', 'document_version': 1,
                'title': '资料', 'location': {'kind': 'docx_paragraph', 'unit': 1,
                'char_start': 0, 'char_end': len(source)}, 'quote': source,
                'url': '/api/v1/documents/49'}
        self.assertIs(document_citation(item, '49', source), item)
        bad = [{'citation': item}, {**item, 'citation': item}]
        for key in item:
            value = copy.deepcopy(item)
            del value[key]
            bad.append(value)
        for key, value in [('document_id', '50'), ('chunk_id', None),
                           ('document_version', 2), ('title', ''),
                           ('quote', source + '!'), ('url', '/foreign')]:
            bad.append({**item, key: value})
        for key, value in [('kind', 'pdf_page'), ('unit', 2),
                           ('char_start', 1), ('char_end', len(source) + 1)]:
            bad.append({**item, 'location': {**item['location'], key: value}})
        for value in bad:
            with self.subTest(value=value), self.assertRaises(AssertionError):
                document_citation(value, '49', source)

    def test_actual_driver_calls_public_item_validator(self):
        tree = ast.parse(Path(__file__).with_name('verify-semantic-default-browser.py').read_text(encoding='utf-8'))
        search = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == 'search')
        calls = [n for n in ast.walk(search) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == 'document_citation']
        self.assertEqual(len(calls), 1)
        self.assertEqual(ast.unparse(calls[0]), "document_citation(data['items'][0], document_id, source)")


if __name__ == '__main__':
    unittest.main()
