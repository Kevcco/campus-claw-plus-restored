"""DI-SC-20/21: source order, license, no executable content and DOCX bounds."""
import tempfile
import unittest
import hashlib
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile
from semantic_source import LICENSE, MAX_HTML, document, pack, sections, select_excerpts


def page(content):
    return ('<p>Allen B. Downey ' + LICENSE + '</p><article class="bd-article"><p>Excluded promotion</p><section id="chapter"><h1>Chapter</h1>' + content + '</section></article><p>Excluded footer</p>').encode()


class SourceTests(unittest.TestCase):
    def test_excerpt_selection_is_stable_meaningful_distinct_and_has_no_question_input(self):
        source = [{'text': f'Lecture {i:02}: ' + 'course explanation ' * 20} for i in range(30)]
        for c in source:
            c['sha256'] = hashlib.sha256(c['text'].encode()).hexdigest()
        a = select_excerpts(source, set())
        self.assertEqual(a, select_excerpts(source, set()))
        self.assertEqual(len({c['sha256'] for c in a}), 10)
        self.assertEqual([source.index(c) for c in a], sorted(source.index(c) for c in a))
        self.assertTrue(all(len(c['text']) >= 180 for c in a))
        b = select_excerpts(source, {c['sha256'] for c in a})
        self.assertFalse({c['sha256'] for c in a} & {c['sha256'] for c in b})
        for items in [source[:9], [source[0]] * 30, [{'text': 'too short', 'sha256': '0' * 64}] * 30, [{**source[0], 'sha256': '0' * 64}] * 30]:
            with self.assertRaises(ValueError):
                select_excerpts(items, set())

    def test_short_summary_chapter_keeps_its_actual_introduction(self):
        result = sections(page('<p>This final summary has no artificial subheadings.</p>'))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['anchor'], 'chapter')
        self.assertEqual(result[0]['blocks'], [('p', 'This final summary has no artificial subheadings.')])

    def test_normal_nested_order_and_no_executable_or_duplicate_text(self):
        raw = page('<section id="first"><h2>1.1 Topic<a class="headerlink">#</a></h2><p>Before <code>x</code> &amp; 𠮷.</p><section id="nested"><h3>Exercise</h3><p>Middle</p></section><p>After</p><ul><li><p>List paragraph</p></li></ul><pre>  x = 1\n  print(x)</pre><script>malicious()</script><figure><p>Image caption</p></figure><details><summary><p>Show code cell content</p><p>Hide code cell content</p></summary><pre>example = 2</pre></details><button><p>Control label</p></button></section><section id="second"><h2>1.2 Other</h2><p>Last</p></section>')
        s = sections(raw)
        self.assertEqual([b[1] for b in s[0]['blocks']], ['Before x & 𠮷.', 'Exercise', 'Middle', 'After', 'List paragraph', '  x = 1\n  print(x)', 'example = 2'])
        self.assertEqual(s[0]['heading'], '1.1 Topic')
        self.assertEqual(s[1]['blocks'], [('p', 'Last')])

    def test_license_and_structure_fail_closed(self):
        valid = page('<section id="one"><h2>One</h2><p>body</p></section><section id="two"><h2>Two</h2><p>body</p></section>')
        for raw in [b'', b'x' * (MAX_HTML + 1), valid.replace(LICENSE.encode(), b'unknown'), valid.replace(b'Allen B. Downey', b'unknown'), valid.replace(b'id="two"', b'id="one"'), valid.replace(b'class="bd-article"', b'class="navigation"')]:
            with self.assertRaises(ValueError):
                sections(raw)

    def test_packing_preserves_text_without_repetition_or_word_splitting(self):
        source = [('p', 'word ' * 300), ('pre', '  value = 1\n  value += 2'), ('p', '最后的资料𠮷。')]
        actual = pack(source)
        self.assertTrue(all(0 < len(t) <= 600 for t in actual))
        self.assertEqual(' '.join(' '.join(t.split()) for t in actual), ' '.join(' '.join(t.split()) for _, t in source))
        for bounds in [(0, 1), (3, 2), (1, 1801)]:
            with self.assertRaises(ValueError):
                pack(source, *bounds)
        with self.assertRaises(ValueError):
            pack([('pre', 'x' * 601)])

    def test_docx_roundtrip_and_no_overwrite_or_external_relationship(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'fixture.docx'
            paragraphs = ['Attribution & title', '<script>not executable</script> 𠮷', 'line1\n  line2']
            document(p, paragraphs)
            with ZipFile(p) as z:
                self.assertEqual(set(z.namelist()), {'[Content_Types].xml', '_rels/.rels', 'word/document.xml'})
                doc = ElementTree.fromstring(z.read('word/document.xml'))
                self.assertEqual([n.text for n in doc.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')], paragraphs)
                self.assertNotIn(b'TargetMode="External"', z.read('_rels/.rels'))
            with self.assertRaises(ValueError):
                document(p, paragraphs)
            with self.assertRaises(ValueError):
                document(Path(tmp) / 'empty.docx', [' '])


if __name__ == '__main__':
    unittest.main()
