"""DI-SC-20/21: bounded, offline parsing of licensed course-text snapshots.

This preparation module never reads configuration or invokes book code/models.
"""
from dataclasses import dataclass, field
from html.parser import HTMLParser
import re
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib

MAX_HTML = 2 * 1024 * 1024
LICENSE = 'https://creativecommons.org/licenses/by-nc-sa/4.0/'
VOID = frozenset('area base br col embed hr img input link meta param source track wbr'.split())
OMIT = frozenset(('script', 'style', 'nav', 'figure', 'iframe', 'svg', 'button', 'summary'))
BLOCKS = frozenset(('p', 'pre', 'li', 'dt', 'dd', 'tr'))


@dataclass
class Node:
    tag: str
    attrs: dict = field(default_factory=dict)
    children: list = field(default_factory=list)

    def walk(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.walk()

    def text(self):
        if self.tag in OMIT or 'headerlink' in self.attrs.get('class', '').split():
            return ''
        if self.tag == 'br':
            return '\n'
        return ''.join(c.text() if isinstance(c, Node) else c for c in self.children)


class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node('root')
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs))
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Node(tag, dict(attrs)))

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                del self.stack[index:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def sections(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= MAX_HTML:
        raise ValueError('invalid HTML size')
    source = raw.decode('utf-8', errors='strict')
    if LICENSE not in source or 'Allen' not in source or 'Downey' not in source:
        raise ValueError('source attribution or license missing')
    parser = Tree()
    parser.feed(source)
    articles = [n for n in parser.root.walk() if n.tag == 'article' and 'bd-article' in n.attrs.get('class', '').split()]
    if len(articles) != 1:
        raise ValueError('exact chapter article required')
    article = articles[0]
    roots = [n for n in article.children if isinstance(n, Node) and n.tag == 'section']
    if len(roots) != 1:
        raise ValueError('exact chapter section required')
    chapter = roots[0]
    result = []

    def blocks(node):
        if node.tag in OMIT:
            return []
        if node.tag in ('h3', 'h4'):
            return [('heading', re.sub(r'\s+', ' ', node.text()).strip())]
        if node.tag in BLOCKS:
            # A list/table wrapper containing paragraphs must not duplicate text.
            nested = [n for n in node.walk() if n is not node and n.tag in BLOCKS]
            if not nested:
                text = node.text()
                text = text.strip('\r\n') if node.tag == 'pre' else re.sub(r'\s+', ' ', text).strip()
                return [(node.tag, text)] if text.strip() else []
        return [b for child in node.children if isinstance(child, Node) for b in blocks(child)]

    intro = [b for node in chapter.children if isinstance(node, Node) and node.tag not in ('section', 'h1') for b in blocks(node)]
    intro = [(kind, text) for kind, text in intro if not text.startswith('Run this notebook on Colab')]
    if intro:
        headings = [n for n in chapter.children if isinstance(n, Node) and n.tag == 'h1']
        anchor = chapter.attrs.get('id')
        if len(headings) != 1 or not anchor or not re.fullmatch(r'[a-z0-9_-]+', anchor):
            raise ValueError('chapter attribution anchor required')
        result.append({'anchor': anchor, 'heading': re.sub(r'\s+', ' ', headings[0].text()).strip(), 'blocks': intro})
    for node in chapter.children:
        if not isinstance(node, Node) or node.tag != 'section':
            continue
        headings = [n for n in node.children if isinstance(n, Node) and n.tag == 'h2']
        anchor = node.attrs.get('id')
        if len(headings) != 1 or not anchor or not re.fullmatch(r'[a-z0-9_-]+', anchor):
            raise ValueError('section heading or anchor missing')
        content = [b for child in node.children if isinstance(child, Node) for b in blocks(child)]
        if content:
            result.append({'anchor': anchor, 'heading': re.sub(r'\s+', ' ', headings[0].text()).strip(), 'blocks': content})
    if not result or len({s['anchor'] for s in result}) != len(result):
        raise ValueError('insufficient or duplicate chapter sections')
    return result


def pack(blocks, minimum=180, maximum=600):
    if not 1 <= minimum <= maximum <= 1800:
        raise ValueError('invalid chunk bounds')
    output, pending = [], ''
    for _, text in blocks:
        if not text.strip():
            continue
        # Splits preserve content; only whitespace at a new paragraph boundary
        # is normalized. No token/answer-dependent splitting or duplicated text.
        while len(text) > maximum:
            cut = max(text.rfind('\n', 1, maximum + 1), text.rfind(' ', 1, maximum + 1))
            if cut < 1:
                raise ValueError('unbreakable source token exceeds chunk budget')
            part, text = text[:cut].strip(), text[cut:].strip()
            if pending:
                output.append(pending)
                pending = ''
            if part:
                output.append(part)
        candidate = pending + ('\n' if pending else '') + text
        if len(candidate) > maximum:
            output.append(pending)
            pending = text
        else:
            pending = candidate
        if len(pending) >= minimum:
            output.append(pending)
            pending = ''
    if pending:
        output.append(pending)
    assert output and all(0 < len(s) <= maximum for s in output)
    return output


def document(path, paragraphs):
    if path.exists() or not paragraphs or any(not p.strip() for p in paragraphs):
        raise ValueError('new nonempty DOCX required')
    def xml(name, text):
        info = __import__('zipfile').ZipInfo(name, (2026, 11, 19, 0, 0, 0))
        info.compress_type = ZIP_DEFLATED
        archive.writestr(info, text.encode('utf-8'))
    with ZipFile(path, 'x') as archive:
        xml('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        xml('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        xml('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + ''.join('<w:p><w:r><w:t xml:space="preserve">'+escape(p)+'</w:t></w:r></w:p>' for p in paragraphs) + '</w:body></w:document>')


def select_excerpts(candidates, used, count=10):
    eligible = [c for c in candidates if len(c['text']) >= 180]
    if len(eligible) < count or type(count) is not int or count < 1:
        raise ValueError('insufficient meaningful source excerpts')
    chosen = []
    for number in range(count):
        target = int((number + .5) * len(eligible) / count)
        for index in sorted(range(len(eligible)), key=lambda i: (abs(i - target), i)):
            item = eligible[index]
            actual = hashlib.sha256(item['text'].encode()).hexdigest()
            if actual != item['sha256']:
                raise ValueError('source excerpt checksum drift')
            if actual not in used:
                used.add(actual)
                chosen.append(index)
                break
        else:
            raise ValueError('insufficient distinct source excerpts')
    return [eligible[index] for index in sorted(chosen)]
