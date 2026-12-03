"""Frozen development inputs only. Never emit relevance labels to a model."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import semantic_evaluation as ev

ROOT=Path(__file__).resolve().parent.parent
CONTRACT=ROOT/'docs/contracts/semantic-corpus/development-calibration-v1.json'


def prepare():
    contract=json.loads(CONTRACT.read_text(encoding='utf-8'))
    corpus=ev.load_corpus(ROOT/contract['corpus'],contract['corpus_sha256'])
    question_file=ROOT/contract['development_questions']
    ev.require(sha256(question_file.read_bytes()).hexdigest()==contract['development_questions_file_sha256'],'development question bytes differ')
    questions=json.loads(question_file.read_text(encoding='utf-8'))
    question_hash=ev.validate_questions(questions,corpus)
    ev.require(questions['cohort']=='development','only development is allowed')
    precommit=(ROOT/contract['precommit']).read_bytes()
    ev.require(sha256(precommit).hexdigest()==contract['precommit_sha256'],'precommit differs')
    method=json.loads(precommit)
    docs=sorted((c for c in corpus['chunks'].values() if c['cohort']=='development'),key=lambda c:(c['document_key'],c['unit']))
    document_inputs=[dict(key=c['key'],input=c['title']+'\n'+c['quote']) for c in docs]
    query_inputs=[dict(key=q['id'],input=method['query_instruction']+q['query']) for q in questions['questions']]
    ev.require(len(document_inputs)==338 and len(query_inputs)==20,'development input counts differ')
    batches=[]
    for role,items in [('document',document_inputs),('query',query_inputs)]:
        for offset in range(0,len(items),4):
            batch=items[offset:offset+4]
            for item in batch:
                item['input_sha256']=sha256(item['input'].encode()).hexdigest()
            batches.append(dict(role=role,items=batch))
    ev.require(len(batches)==90,'development batch count differs')
    return dict(version=1,cohort='development',contract_sha256=sha256(CONTRACT.read_bytes()).hexdigest(),
                corpus_sha256=corpus['archive_sha256'],question_set_sha256=question_hash,
                model=contract['model'],dimension=4096,batch_size=4,batches=batches)


if __name__=='__main__':
    if len(sys.argv)!=1:raise ValueError('No cohort/path/model overrides')
    print(json.dumps(prepare(),ensure_ascii=True,separators=(',',':')))
