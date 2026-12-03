"""Seal thresholds only from the fixed development run, never formal scores."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
import time
import semantic_evaluation as ev
import semantic_retrieval as sr

ROOT=Path(__file__).resolve().parent.parent


def main(directory):
    directory=Path(directory).resolve()
    ev.require(directory.parent==ROOT/'output/model-service/development' and re.fullmatch('run-[0-9a-f]{12}',directory.name),'unexpected development run directory')
    for path in (directory,directory.parent,directory.parent.parent):ev.require(not path.is_symlink(),'development run cannot be a link')
    def read(name,limit):
        path=directory/name
        ev.require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit,'missing or invalid development evidence')
        return path.read_bytes()
    contract_path=ROOT/'docs/contracts/semantic-corpus/development-calibration-v1.json'
    contract=json.loads(contract_path.read_bytes())
    plan_bytes=read('development-plan.json',2<<20);plan=json.loads(plan_bytes)
    parent_bytes=read('results.json',1<<20);parent=json.loads(parent_bytes)
    proof_bytes=read('progress.json',1<<20);proof=json.loads(proof_bytes)
    ev.require(parent['success'] is True and parent['actual_fees_verified'] is True and parent['source_unchanged'] is True and all(c['exit_code']==0 for c in parent['cleanup']),'native parent proof incomplete')
    ev.require(plan['cohort']=='development' and plan['contract_sha256']==sha256(contract_path.read_bytes()).hexdigest(),'calibration contract differs')
    ev.require(sha256(plan_bytes).hexdigest()==parent['plan_sha256']==proof['plan_sha256'],'calibration plan digest differs')
    vectors=sr.load_vectors(plan,proof,read('vectors.f32',358*16384))
    corpus=ev.load_corpus(ROOT/contract['corpus'],contract['corpus_sha256'])
    question_bytes=(ROOT/contract['development_questions']).read_bytes()
    ev.require(sha256(question_bytes).hexdigest()==contract['development_questions_file_sha256'],'development question bytes differ')
    questions=json.loads(question_bytes);ev.require(questions['cohort']=='development','formal questions cannot select thresholds')
    ev.require(ev.validate_questions(questions,corpus)==plan['question_set_sha256'],'development set binding differs')
    precommit_bytes=(ROOT/contract['precommit']).read_bytes()
    ev.require(sha256(precommit_bytes).hexdigest()==contract['precommit_sha256'],'precommit differs')
    precommit=json.loads(precommit_bytes)
    chunks=sorted((c for c in corpus['chunks'].values() if c['cohort']=='development'),key=lambda c:(c['document_key'],c['unit']))
    by_key={item['key']:item for batch in plan['batches'] for item in batch['items']}
    for chunk in chunks:ev.require(by_key[chunk['key']]['input']==chunk['title']+'\n'+chunk['quote'],'document input differs')
    rankings={}
    started=time.monotonic()
    for question in questions['questions']:
        ev.require(by_key[question['id']]['input']==precommit['query_instruction']+question['query'],'query input differs')
        rankings[question['id']]=sr.rank(question['query'],chunks,vectors,vectors[question['id']])
    trials=[]
    for cosine in range(35,86,5):
        for gap in range(0,13,2):
            result=sr.ranking_result(questions,corpus,rankings,'hybrid',cosine/100,gap/100)
            trials.append(dict(cosine=cosine/100,gap=gap/100,metrics=ev.score(questions,corpus,result)))
    chosen=ev.select_development_threshold(questions,corpus,trials)
    selection=directory/'selection';selection.mkdir(mode=0o700)
    def write(name,value):
        with (selection/name).open('x',encoding='utf-8') as stream:
            json.dump(value,stream,ensure_ascii=False,indent=2,allow_nan=False);stream.write('\n');stream.flush();os.fsync(stream.fileno())
    write('trials.json',trials)
    metrics={}
    for mode in ('keyword','vector','hybrid'):
        result=sr.ranking_result(questions,corpus,rankings,mode,chosen['cosine'],chosen['gap'])
        write(mode+'-rankings.json',result);metrics[mode]=ev.score(questions,corpus,result)
    seal=dict(status='owner-selected-development-only-thresholds',scope='True model development calibration only, not formal quality/runtime performance',
              cosine=chosen['cosine'],gap=chosen['gap'],trials=77,selection_mode='hybrid',model=contract['model'],dimensions=4096,
              corpus_sha256=contract['corpus_sha256'],question_set_sha256=plan['question_set_sha256'],plan_sha256=parent['plan_sha256'],
              native_parent_sha256=sha256(parent_bytes).hexdigest(),native_progress_sha256=sha256(proof_bytes).hexdigest(),
              vectors_sha256=proof['vectors_sha256'],precommit_sha256=contract['precommit_sha256'],metrics=metrics,
              ranking_calibration_ms=round((time.monotonic()-started)*1000,3),formal_executions=0)
    write('thresholds.json',seal)
    print(json.dumps(dict(selection=str(selection),cosine=chosen['cosine'],gap=chosen['gap'],development_metrics=metrics['hybrid']),ensure_ascii=True))


if __name__=='__main__':
    if len(sys.argv)!=2:raise ValueError('One fixed development run is required')
    main(sys.argv[1])
