"""Explicit, bounded public-source preparation. Never accesses model config."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import time
import urllib.request
from semantic_source import sections, pack, document, select_excerpts, MAX_HTML, LICENSE

ROOT = Path(__file__).resolve().parents[1]
PROFILE = ROOT / 'docs/contracts/semantic-corpus/preparation.json'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('source redirects are forbidden')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def owned(run):
    if not re.fullmatch(r'[a-z0-9-]{1,64}', run):
        raise ValueError('invalid preparation identifier')
    parent = ROOT / 'output/semantic-source'
    parent.mkdir(parents=True, exist_ok=True)
    if parent.is_symlink() or not parent.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError('linked source parent forbidden')
    target = parent / run
    if target.is_symlink() or target.resolve().parent != parent.resolve():
        raise ValueError('preparation directory outside owned boundary')
    return target


def load_profile():
    p = json.loads(PROFILE.read_text(encoding='utf-8'))
    assert p['status'] == 'owner-frozen-preparation-only'
    assert p['runtime_activation'] is False and p['paid_model_calls'] is False
    assert [(s['id'], s['chapters'], s['development_chapter']) for s in p['sources']] == [('python', 19, 9), ('stats', 14, 8), ('bayes', 20, 6)]
    assert all(s['origin'] == 'https://allendowney.github.io' and re.fullmatch(r'/Think(?:Python|Stats|Bayes2)/', s['path']) for s in p['sources'])
    return p


def download(run, reuse=None):
    profile, directory = load_profile(), owned(run)
    directory.mkdir(exist_ok=False)
    (directory / 'raw').mkdir()
    records, errors = [], []
    cached = {}
    if reuse:
        previous = owned(reuse)
        old = json.loads((previous / 'download.json').read_text(encoding='utf-8'))
        for item in old['records']:
            expected = next(s for s in profile['sources'] if s['id'] == item['book'])
            assert item['url'] == expected['origin'] + expected['path'] + f"chap{item['chapter']:02}.html"
            path = previous / item['file']
            assert path.resolve().parent == (previous / 'raw').resolve() and path.resolve().is_relative_to(previous.resolve()) and not path.is_symlink()
            raw = path.read_bytes()
            assert len(raw) == item['bytes'] and sha(raw) == item['sha256']
            sections(raw)
            cached[(item['book'], item['chapter'])] = (item, path)

    def fetch(source, chapter):
        url = source['origin'] + source['path'] + f'chap{chapter:02}.html'
        filename = f"{source['id']}-chap{chapter:02}.html"
        if (source['id'], chapter) in cached:
            original, path = cached[(source['id'], chapter)]
            shutil.copyfile(path, directory / 'raw' / filename)
            return {**original, 'file': 'raw/' + filename, 'sections': len(sections(path.read_bytes())), 'reused_from': reuse, 'network_attempts': 0}
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        for attempt in range(1, 4):
            try:
                with opener.open(urllib.request.Request(url, headers={'User-Agent': 'CampusClawPlus-noncommercial-course-fixture/1.0'}), timeout=30) as response:
                    if response.status != 200 or 'html' not in response.headers.get('Content-Type', ''):
                        raise ValueError('public source response rejected')
                    raw = response.read(MAX_HTML + 1)
                break
            except urllib.error.URLError:
                if attempt == 3:
                    raise
                time.sleep(attempt)
        with (directory / 'raw' / filename).open('xb') as output:
            output.write(raw)
        parsed = sections(raw)
        return {'book': source['id'], 'chapter': chapter, 'url': url, 'file': 'raw/' + filename, 'bytes': len(raw), 'sha256': sha(raw), 'sections': len(parsed), 'fetched_utc': datetime.now(timezone.utc).isoformat(), 'network_attempts': attempt}

    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = {executor.submit(fetch, source, chapter): (source['id'], chapter) for source in profile['sources'] for chapter in range(1, source['chapters'] + 1)}
        for future in as_completed(futures):
            book, chapter = futures[future]
            try:
                records.append(future.result())
                print(f'public course source {len(records)}/53', flush=True)
            except Exception as error:
                errors.append({'book': book, 'chapter': chapter, 'error_type': type(error).__name__, 'error': str(error)})
    save(directory / 'download.json', {'profile_sha256': sha(PROFILE.read_bytes()), 'records': sorted(records, key=lambda r: (r['book'], r['chapter'])), 'errors': errors, 'exit_code': 0 if len(records) == 53 and not errors else 1})
    if errors or len(records) != 53:
        raise ValueError('source preparation incomplete; original partial inputs retained')
    print(json.dumps({'directory': str(directory.relative_to(ROOT)), 'sources': len(records), 'paid_model_calls': 0}))


def build(run):
    profile, directory = load_profile(), owned(run)
    manifest = json.loads((directory / 'download.json').read_text(encoding='utf-8'))
    assert manifest['exit_code'] == 0 and manifest['errors'] == [] and len(manifest['records']) == 53
    assert manifest['profile_sha256'] == sha(PROFILE.read_bytes())
    derived = directory / 'derived'
    derived.mkdir(exist_ok=False)
    documents = []
    for record in manifest['records']:
        source = next(s for s in profile['sources'] if s['id'] == record['book'])
        path = directory / record['file']
        assert path.resolve().parent == (directory / 'raw').resolve() and path.resolve().is_relative_to(directory.resolve()) and not path.is_symlink()
        raw = path.read_bytes()
        assert len(raw) == record['bytes'] and sha(raw) == record['sha256']
        parsed = sections(raw)
        lengths = [sum(len(text) for _, text in s['blocks']) for s in parsed]
        parts = source.get('document_parts', {}).get(str(record['chapter']), 2)
        assert len(parsed) >= parts
        splits = [0]
        for part in range(1, parts):
            splits.append(min(range(splits[-1] + 1, len(parsed) - (parts - part) + 1), key=lambda i: abs(sum(lengths[:i]) - sum(lengths) * part / parts)))
        splits.append(len(parsed))
        cohort = 'development' if record['chapter'] == source['development_chapter'] else 'formal'
        for index in range(parts):
            part, selected = chr(ord('a') + index), parsed[splits[index]:splits[index + 1]]
            key = f"{source['id']}-c{record['chapter']:02}-{part}"
            title = f"{source['book']} - Chapter {record['chapter']} - Part {part.upper()}"
            credit = f"Adapted from {source['book']} by {source['author']}. Source: {record['url']} Text: {LICENSE} Changes: text-only extraction, paragraph regrouping, chapter split and DOCX conversion. No images; no endorsement."
            paragraphs, entries = [title, credit], []
            for section in selected:
                paragraphs.append(section['heading'])
                for text in pack(section['blocks']):
                    paragraphs.append(text)
                    entries.append({'key': key + ':p' + str(len(paragraphs)), 'unit': len(paragraphs), 'source_anchor': section['anchor'], 'source_heading': section['heading'], 'text': text, 'sha256': sha(text.encode())})
            body, offset = '\n\n'.join(paragraphs), 0
            for unit, paragraph in enumerate(paragraphs, 1):
                for entry in entries:
                    if entry['unit'] == unit:
                        entry['char_start'], entry['char_end'] = offset, offset + len(paragraph)
                offset += len(paragraph) + 2
            file = key + '.docx'
            document(derived / file, paragraphs)
            documents.append({'key': key, 'cohort': cohort, 'title': title, 'file': file, 'file_sha256': sha((derived / file).read_bytes()), 'source': record, 'license': LICENSE, 'author': source['author'], 'body': body, 'paragraphs': paragraphs, 'content_chunks': entries})
    formal = [d for d in documents if d['cohort'] == 'formal']
    development = [d for d in documents if d['cohort'] == 'development']
    content = [c for d in formal for c in d['content_chunks']]
    counts = {'formal_documents': len(formal), 'formal_content_chunks': len(content), 'unique_formal_content_chunks': len({c['sha256'] for c in content}), 'development_documents': len(development), 'development_content_chunks': sum(len(d['content_chunks']) for d in development)}
    passed = len(formal) == 100 and len(development) == 6 and len(content) >= 1000 and counts['unique_formal_content_chunks'] >= 1000
    save(derived / 'corpus-candidate.json', {'status': 'prepared-not-frozen-not-evaluated', 'profile_sha256': sha(PROFILE.read_bytes()), 'counts': counts, 'documents': documents, 'exit_code': 0 if passed else 1, 'paid_model_calls': 0})
    print(json.dumps(counts), flush=True)
    if not passed:
        raise ValueError('corpus size criterion not met; candidate and original source retained')


def curate(run):
    profile, directory = load_profile(), owned(run)
    pool_path = directory / 'derived/corpus-candidate.json'
    assert sha(pool_path.read_bytes()) == profile['excerpt_selection']['source_pool_sha256']
    pool = json.loads(pool_path.read_text(encoding='utf-8'))
    assert pool['exit_code'] == 0 and pool['status'] == 'prepared-not-frozen-not-evaluated'
    target = directory / 'excerpts'
    target.mkdir(exist_ok=False)
    documents, used = [], set()
    for source in pool['documents']:
        original = directory / 'derived' / source['file']
        assert original.resolve().parent == (directory / 'derived').resolve() and not original.is_symlink()
        assert sha(original.read_bytes()) == source['file_sha256']
        for c in source['content_chunks']:
            assert sha(c['text'].encode()) == c['sha256'] and source['body'][c['char_start']:c['char_end']] == c['text']
        if source['cohort'] == 'development':
            shutil.copyfile(original, target / source['file'])
            documents.append(source)
            continue
        selected = select_excerpts(source['content_chunks'], used)
        title = source['title'] + ' - selected course excerpts'
        credit = source['paragraphs'][1] + ' Ten uniformly selected source passages; not the complete chapter.'
        paragraphs, entries, offset = [], [], 0
        for unit, chunk in enumerate(selected, 1):
            text = chunk['source_heading'] + '\n' + chunk['text']
            if unit == 1:
                text = title + '\n' + credit + '\n\n' + text
            assert len(text) < 2000
            paragraphs.append(text)
            entries.append({'key': source['key'] + ':p' + str(unit), 'unit': unit, 'char_start': offset, 'char_end': offset + len(text), 'source_anchor': chunk['source_anchor'], 'source_heading': chunk['source_heading'], 'text': text, 'sha256': sha(text.encode()), 'original_pool_key': chunk['key'], 'original_text_sha256': chunk['sha256']})
            offset += len(text) + 2
        document(target / source['file'], paragraphs)
        documents.append({**source, 'title': title, 'file_sha256': sha((target / source['file']).read_bytes()), 'body': '\n\n'.join(paragraphs), 'paragraphs': paragraphs, 'content_chunks': entries})
    formal = [d for d in documents if d['cohort'] == 'formal']
    assert len(formal) == 100 and len(used) == 1000 and all(len(d['paragraphs']) == len(d['content_chunks']) == 10 for d in formal)
    counts = {'formal_documents': 100, 'formal_content_chunks': 1000, 'unique_source_passages': len(used), 'development_documents': 6, 'development_content_chunks': sum(len(d['content_chunks']) for d in documents if d['cohort'] == 'development')}
    save(target / 'corpus-candidate.json', {'status': 'prepared-excerpts-not-frozen-not-evaluated', 'profile_sha256': sha(PROFILE.read_bytes()), 'source_pool_sha256': sha(pool_path.read_bytes()), 'counts': counts, 'documents': documents, 'paid_model_calls': 0, 'exit_code': 0})
    print(json.dumps(counts))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('download', 'build', 'curate'))
    parser.add_argument('run')
    parser.add_argument('--reuse-run')
    args = parser.parse_args()
    if args.mode == 'download':
        download(args.run, args.reuse_run)
    else:
        assert args.reuse_run is None
        {'build': build, 'curate': curate}[args.mode](args.run)
