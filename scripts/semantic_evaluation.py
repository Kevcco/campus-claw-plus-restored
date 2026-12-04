"""DI-SC-20..23 offline gold/quote/metric checks, never a retrieval substitute.

This module has no network/model/config dependencies. Real HTTPS/SQL/model
drivers must produce their own provenance and receipts before these metrics
can be evidence of runtime quality. Unit-fixture rankings are only unit tests.
"""
from collections import Counter
from hashlib import sha256
from math import isfinite
from pathlib import Path, PurePosixPath
import json
import re
from zipfile import ZipFile


class EvaluationError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise EvaluationError(message)


def text(value, maximum=4000):
    return isinstance(value, str) and 0 < len(value) <= maximum and value == value.strip()


def digest(value):
    return sha256(value.encode('utf-8')).hexdigest()


def closed(obj, fields, name):
    require(isinstance(obj, dict) and set(obj) == set(fields.split()), name + ': unexpected or missing fields')


def canonical_hash(value):
    return digest(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')))


def load_corpus(path, expected_sha256):
    """Read the pinned local corpus without extracting any archive member."""
    require(isinstance(expected_sha256, str) and re.fullmatch('[0-9a-f]{64}', expected_sha256), 'invalid corpus digest')
    path = Path(path)
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 4 * 1024 * 1024, 'invalid corpus archive')
    raw = path.read_bytes()
    require(sha256(raw).hexdigest() == expected_sha256, 'corpus archive digest differs')
    with ZipFile(path) as archive:
        members = archive.infolist()
        names = [i.filename for i in members]
        require(len(names) == len(set(names)) and len(names) <= 128, 'duplicate or excess corpus members')
        require(sum(i.file_size for i in members) <= 4 * 1024 * 1024, 'excess expanded corpus bytes')
        for name in names:
            p = PurePosixPath(name)
            require(not p.is_absolute() and '..' not in p.parts and '\\' not in name and len(p.parts) == 1, 'unsafe corpus member')
        corpus = json.loads(archive.read('corpus-candidate.json'))
        docs, chunks, chapter_cohorts = {}, {}, {}
        for d in corpus['documents']:
            key = d['key']
            require(re.fullmatch(r'(python|stats|bayes)-c\d{2}-[abc]', key) and key not in docs, 'invalid or duplicate document key')
            require(d['cohort'] in ('formal', 'development'), 'unknown document cohort')
            chapter = key.rsplit('-', 1)[0]
            require(chapter_cohorts.setdefault(chapter, d['cohort']) == d['cohort'], 'chapter split crosses cohorts')
            require(d['file'] in names and sha256(archive.read(d['file'])).hexdigest() == d['file_sha256'], 'document bytes differ')
            require(text(d['title']) and d['body'] == '\n\n'.join(d['paragraphs']), 'document body differs')
            offset = 0
            for unit, paragraph in enumerate(d['paragraphs'], 1):
                require(isinstance(paragraph, str) and len(paragraph) > 0, 'empty paragraph')
                ckey = f'{key}:p{unit}'
                chunks[ckey] = dict(key=ckey, document_key=key, title=d['title'], cohort=d['cohort'],
                                    unit=unit, char_start=offset, char_end=offset + len(paragraph),
                                    quote=paragraph, quote_sha256=digest(paragraph))
                offset += len(paragraph) + 2
            for c in d['content_chunks']:
                ckey = c['key']
                require(ckey in chunks and chunks[ckey]['document_key'] == key, 'content chunk points outside document')
                actual = chunks[ckey]
                require(c['text'] == actual['quote'] and c['sha256'] == actual['quote_sha256']
                        and c['unit'] == actual['unit'] and c['char_start'] == actual['char_start']
                        and c['char_end'] == actual['char_end'], 'content chunk quote/location differs')
            require(len({c['key'] for c in d['content_chunks']}) == len(d['content_chunks']), 'duplicate content key')
            if d['cohort'] == 'formal':
                require(len(d['paragraphs']) == len(d['content_chunks']) == 10, 'formal document does not have ten actual chunks')
            docs[key] = d
    require(Counter(d['cohort'] for d in docs.values()) == {'formal': 100, 'development': 6}, 'corpus document counts differ')
    require(sum(c['cohort'] == 'formal' for c in chunks.values()) == 1000, 'formal chunk count differs')
    return dict(archive_sha256=expected_sha256, documents=docs, chunks=chunks)


def validate_questions(bundle, corpus):
    closed(bundle, 'format_version id owner status cohort created_utc corpus_archive_sha256 scenarios annotation_policy partition_policy questions', 'question set')
    require(type(bundle['format_version']) is int and bundle['format_version'] == 1, 'unknown question format')
    cohort = bundle['cohort']
    require(cohort in ('development', 'formal'), 'unknown question cohort')
    require(bundle['status'] == 'owner-frozen-' + cohort + '-only', 'question set is not frozen for its cohort')
    require(text(bundle['id'], 100) and text(bundle['owner'], 100) and text(bundle['created_utc'], 100), 'missing question identity')
    require(isinstance(bundle['scenarios'], list) and 'DI-SC-20' in bundle['scenarios'] and 'DI-SC-21' in bundle['scenarios'], 'missing scenario mapping')
    require(text(bundle['annotation_policy']) and text(bundle['partition_policy']), 'missing annotation/partition policy')
    require(bundle['corpus_archive_sha256'] == corpus['archive_sha256'], 'question/corpus digest differs')
    questions = bundle['questions']
    require(isinstance(questions, list) and len(questions) == (20 if cohort == 'development' else 100), 'question count differs')
    ids, queries, counts = set(), set(), Counter()
    for q in questions:
        closed(q, 'id kind query answer_summary relevant absence_reason', 'question')
        require(text(q['id'], 100) and q['id'] not in ids, 'duplicate/invalid question identity')
        require(text(q['query'], 2000) and q['query'] not in queries, 'duplicate/invalid query')
        ids.add(q['id']); queries.add(q['query'])
        kind = q['kind']
        require(kind in ('paraphrase', 'exact', 'no_answer'), 'unknown question kind')
        counts[kind] += 1
        relevant = q['relevant']
        require(isinstance(relevant, list), 'relevance is not a list')
        if kind == 'no_answer':
            require(not relevant and q['answer_summary'] is None and text(q['absence_reason']), 'unanswerable question has an answer or lacks absence rationale')
            continue
        require(1 <= len(relevant) <= 5 and text(q['answer_summary']) and q['absence_reason'] is None, 'invalid answerable annotation')
        seen = set()
        for ref in relevant:
            closed(ref, 'document_key chunk_key quote_sha256 reason', 'relevance')
            require(text(ref['chunk_key'], 100) and ref['chunk_key'] not in seen, 'duplicate/invalid relevance key')
            seen.add(ref['chunk_key'])
            require(ref['chunk_key'] in corpus['chunks'], 'unknown relevance chunk')
            c = corpus['chunks'][ref['chunk_key']]
            require(c['cohort'] == cohort and c['document_key'] == ref['document_key'], 'relevance crosses cohort/document')
            require(c['quote_sha256'] == ref['quote_sha256'] and text(ref['reason']), 'relevance quote/reason differs')
        if kind == 'exact':
            require(any(q['query'] in corpus['chunks'][r['chunk_key']]['quote'] for r in relevant), 'exact question has no literal support')
    expected = {'paraphrase': 10, 'no_answer': 10} if cohort == 'development' else {'paraphrase': 50, 'exact': 30, 'no_answer': 20}
    require(counts == expected, 'question groups differ from the frozen partition')
    return canonical_hash(bundle)


def document_inputs(corpus, cohort):
    """Only persistent document text. No question/gold argument is accepted."""
    require(cohort in ('formal', 'development'), 'unknown document input cohort')
    return [dict(chunk_key=c['key'], input=c['title'] + '\n' + c['quote'], quote_sha256=c['quote_sha256'])
            for c in corpus['chunks'].values() if c['cohort'] == cohort]


def score(bundle, corpus, result):
    """Score one complete run, refusing errors, missing rows and stale quotes."""
    set_hash = validate_questions(bundle, corpus)
    closed(result, 'format_version question_set_id question_set_sha256 corpus_archive_sha256 mode rows', 'ranking run')
    require(type(result['format_version']) is int and result['format_version'] == 1, 'unknown ranking format')
    require(result['question_set_id'] == bundle['id'] and result['question_set_sha256'] == set_hash
            and result['corpus_archive_sha256'] == corpus['archive_sha256'], 'ranking run identity differs')
    require(result['mode'] in ('keyword', 'vector', 'hybrid'), 'unknown retrieval mode')
    require(isinstance(result['rows'], list) and len(result['rows']) == len(bundle['questions']), 'missing/extra ranking rows')
    rows = {}
    questions = {q['id']: q for q in bundle['questions']}
    for row in result['rows']:
        closed(row, 'question_id status hits', 'ranking row')
        qid = row['question_id']
        require(text(qid, 100) and qid in questions and qid not in rows, 'unknown/duplicate ranking question')
        require(row['status'] in ('ok', 'no_sources'), 'dependency/error result cannot be scored as no answer')
        require(isinstance(row['hits'], list) and len(row['hits']) <= 10, 'excess/invalid hits')
        require((row['status'] == 'no_sources') == (not row['hits']), 'empty-result status differs')
        seen = set()
        for hit in row['hits']:
            closed(hit, 'chunk_key quote', 'hit')
            key = hit['chunk_key']
            require(text(key, 100) and key in corpus['chunks'] and key not in seen, 'unknown/duplicate hit')
            seen.add(key)
            c = corpus['chunks'][key]
            require(c['cohort'] == bundle['cohort'], 'hit crosses evaluation cohort')
            require(hit['quote'] == c['quote'], 'returned quote differs from frozen persistent paragraph')
        rows[qid] = row
    totals = Counter()
    recall, reciprocal, para, exact = [], [], [], []
    per_question = []
    for q in bundle['questions']:
        hits = [h['chunk_key'] for h in rows[q['id']]['hits']]
        relevant = {r['chunk_key'] for r in q['relevant']}
        if q['kind'] == 'no_answer':
            totals['no_answer_count'] += 1
            totals['correct_empty'] += int(not hits)
            totals['false_answer'] += int(bool(hits))
            per_question.append(dict(id=q['id'], kind=q['kind'], correct_empty=not hits))
            continue
        totals['answerable_count'] += 1
        totals['true_answer'] += int(bool(hits))
        totals['missed_answer'] += int(not hits)
        r5 = len(relevant.intersection(hits[:5])) / len(relevant)
        rr = next((1 / rank for rank, key in enumerate(hits[:10], 1) if key in relevant), 0)
        recall.append(r5); reciprocal.append(rr)
        (para if q['kind'] == 'paraphrase' else exact).append(r5)
        per_question.append(dict(id=q['id'], kind=q['kind'], relevant_count=len(relevant), recall_at_5=r5, reciprocal_rank_at_10=rr))
    mean = lambda values: sum(values) / len(values) if values else None
    tp, fp, fn = totals['true_answer'], totals['false_answer'], totals['missed_answer']
    return dict(scope='offline metric calculation; runtime provenance must be supplied separately',
                cohort=bundle['cohort'], mode=result['mode'], question_set_sha256=set_hash,
                **{k: totals[k] for k in ('answerable_count', 'no_answer_count', 'correct_empty', 'true_answer', 'false_answer', 'missed_answer')},
                recall_at_5=mean(recall), mrr_at_10=mean(reciprocal),
                paraphrase_recall_at_5=mean(para), exact_recall_at_5=mean(exact),
                answerability_f1=2 * tp / (2 * tp + fp + fn) if tp + fp + fn else 0,
                per_question=per_question)


def select_development_threshold(bundle, corpus, trials):
    """Fixed pre-question grid; never accept formal scores as tuning inputs."""
    set_hash = validate_questions(bundle, corpus)
    require(bundle['cohort'] == 'development', 'formal questions must never select thresholds')
    cosine = [i / 100 for i in range(35, 86, 5)]
    gap = [i / 100 for i in range(0, 13, 2)]
    require(isinstance(trials, list) and len(trials) == len(cosine) * len(gap), 'incomplete calibration grid')
    seen = set()
    for t in trials:
        closed(t, 'cosine gap metrics', 'calibration trial')
        pair = (t['cosine'], t['gap'])
        require(type(t['cosine']) in (float, int) and type(t['gap']) in (float, int)
                and t['cosine'] in cosine and t['gap'] in gap and pair not in seen, 'invalid/duplicate calibration threshold')
        seen.add(pair)
        m = t['metrics']
        require(isinstance(m, dict) and m.get('cohort') == 'development' and m.get('question_set_sha256') == set_hash
                and m.get('answerable_count') == 10 and m.get('no_answer_count') == 10, 'only the independent development set may select thresholds')
        for field in ('answerability_f1', 'recall_at_5', 'mrr_at_10'):
            require(type(m.get(field)) in (float, int) and isfinite(m[field]) and 0 <= m[field] <= 1, 'invalid calibration metric')
        require(type(m.get('false_answer')) is int and 0 <= m['false_answer'] <= 10, 'invalid calibration false-answer count')
    return max(trials, key=lambda t: (t['metrics']['answerability_f1'], t['metrics']['recall_at_5'],
                                      t['metrics']['mrr_at_10'], -t['metrics']['false_answer'], t['cosine'], t['gap']))
