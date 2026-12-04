"""RQ-01: deterministic gold compilation and immutable local freeze, no model IO."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from rag_quality import digest, near_duplicate, require, validate_dataset

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = ROOT/'document-parser/testdata/rag-quality-v1'


def encoded(value):
    return (json.dumps(value,ensure_ascii=False,sort_keys=True,indent=2)+'\n').encode('utf8')


def compile_corpus(authoring):
    require(len(authoring['families']) == 28, 'expected 8 development and 20 formal families')
    sources, questions = [], []
    counts = Counter()
    for f in authoring['families']:
        require(f['split'] in ('development','formal'), 'invalid family split')
        ordinal = counts[f['split']]; counts[f['split']] += 1
        require(len(f['parts']) == 4 and len(f['questions']) == 5, 'incomplete authored family')
        for i, paragraph in enumerate(f['parts']):
            sources.append(dict(id=f['id']+'-p'+str(i+1), family=f['id'], split=f['split'], version=1,
                                title=f['title'], unit=i+1, text=paragraph,
                                license='project-authored-local-evaluation', author='Codex',
                                provenance=authoring['provenance'], format='table-or-record' if i==3 else 'paragraph'))
        kinds = ['paraphrase','paraphrase','exact','multi' if ordinal%2==0 else 'table','unanswerable']
        for i, (query, references, answer) in enumerate(f['questions']):
            require(bool(references) == (i < 4), 'answerability differs')
            if kinds[i] == 'multi': require(len(references) >= 2, 'multi evidence missing')
            for ref in references: require(type(ref) is int and 0 <= ref < 4, 'invalid evidence reference')
            if kinds[i] == 'table': require(3 in references, 'table/record evidence missing')
            if kinds[i] == 'exact': require(any(query in f['parts'][r] for r in references), 'exact query absent')
            qid = f['id']+'-q'+str(i+1)
            points = [qid+'-answer'] if references else []
            questions.append(dict(id=qid, family=f['id'], question_group=f['id'], split=f['split'], kind=kinds[i],
                query=query, allowed_sources=[],
                gold=[dict(source_id=f['id']+'-p'+str(r+1), start=0, end=len(f['parts'][r]), relevance=3) for r in references],
                points=points, answer_key={p:answer for p in points}, acceptable_answer=answer,
                refusal_reason=answer if not references else '', rubric='按全部事实要点核对；同义表述可接受，不能只匹配关键词。',
                all_gold_required=kinds[i]=='multi'))
    require(counts == Counter(development=8,formal=20), 'family counts differ')
    for q in questions: q['allowed_sources'] = [s['id'] for s in sources if s['split']==q['split']]
    data = dict(schema='rag-quality-v1', version='20261201-v1', sources=sources, questions=questions,
                provenance=authoring['provenance'], author='Codex', reviewer=authoring['reviewer'],
                independent_blind_review=False,
                limitations=['自建虚构课堂资料，不能代表真实教材全部难度', '评测实现者同时出题与复核，不是独立盲审',
                             '家族及近重复检查不能证明所有语义改写都不存在'])
    validate_dataset(data, formal=True)
    return data


def prior_query_review(data):
    """Historical gold is compared for duplication only, never run or retuned."""
    records=[]
    for name in ('semantic-v2/development-questions.json','semantic-v2/formal-questions.json','semantic-v3/formal-questions.json'):
        path=DIRECTORY.parent/name; old=json.loads(path.read_bytes()); queries=[]
        def visit(value):
            if isinstance(value,dict):
                if isinstance(value.get('query'),str): queries.append(value['query'])
                for child in value.values():visit(child)
            elif isinstance(value,list):
                for child in value:visit(child)
        visit(old); require(bool(queries), 'historical queries absent')
        for q in data['questions']:
            require(not any(near_duplicate(q['query'], oldq) for oldq in queries), 'historical query duplication')
        records.append(dict(path=path.relative_to(ROOT).as_posix(),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),queries=len(queries)))
    return records


def artifacts(data):
    result={'dataset.json':encoded(data)}
    for split in ('development','formal'):
        part={**data,'sources':[s for s in data['sources'] if s['split']==split],
              'questions':[q for q in data['questions'] if q['split']==split]}
        result[split+'.json']=encoded(part)
    # Input documents omit queries and all gold labels. Formal questions cannot
    # accidentally be embedded as part of the source index.
    result['documents.json']=encoded(dict(version=data['version'],documents=[
        dict(key=f,split=s['split'],title=s['title'],paragraphs=[p['text'] for p in data['sources'] if p['family']==f])
        for f,s in {s['family']:s for s in reversed(data['sources'])}.items()]))
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['freeze','check'])
    args=parser.parse_args()
    source=DIRECTORY/'authoring.json'; data=compile_corpus(json.loads(source.read_bytes()))
    history=prior_query_review(data); files=artifacts(data)
    manifest=dict(schema='rag-gold-freeze-v1', dataset_sha256=digest(data),
                  authoring_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                  artifacts={name:hashlib.sha256(raw).hexdigest() for name,raw in files.items()},
                  counts=dict(development=40,formal=100,source_families=28,source_units=112),
                  formal_strata=dict(Counter(q['kind'] for q in data['questions'] if q['split']=='formal')),
                  historical_dedup=history, independent_blind_review=False,
                  scope='仅金标冻结，尚未运行检索；正式集不用于调参，失败不覆盖',
                  corpus_author='Codex',corpus_reviewer='Codex',model_calls=0)
    path=DIRECTORY/'freeze.json'
    if args.action=='freeze':
        require(not path.exists() and all(not (DIRECTORY/name).exists() for name in files), 'freeze already exists')
        for name,raw in files.items():
            with (DIRECTORY/name).open('xb') as stream:stream.write(raw)
        with path.open('xb') as stream:stream.write(encoded(manifest))
    else:
        require(path.read_bytes()==encoded(manifest), 'freeze manifest changed')
        for name,raw in files.items():require((DIRECTORY/name).read_bytes()==raw, 'frozen artifact changed: '+name)
    print(json.dumps(dict(action=args.action,counts=manifest['counts'],formal_strata=manifest['formal_strata'],
                         dataset_sha256=manifest['dataset_sha256'],model_calls=0)))


if __name__=='__main__':main()
