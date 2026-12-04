from pathlib import Path
import sys,json,hashlib,datetime,os,tempfile,runpy
ROOT=Path(__file__).resolve().parents[2];HOME=Path(__file__).resolve().parent;sys.path.insert(0,str(ROOT/'scripts'))
import semantic_evaluation as ev
def atomic(path,raw):
 p=ROOT/path;p.parent.mkdir(parents=True,exist_ok=True);assert not p.exists(),str(p)+' already frozen'
 fd,t=tempfile.mkstemp(dir=p.parent);os.close(fd);Path(t).write_bytes(raw if isinstance(raw,bytes) else raw.encode());os.replace(t,p)
sha=lambda b:hashlib.sha256(b).hexdigest()
contract=json.loads((ROOT/'docs/contracts/semantic-corpus/development-calibration-v1.json').read_bytes());corpus=ev.load_corpus(ROOT/contract['corpus'],contract['corpus_sha256'])
paras=json.loads((HOME/'new-paraphrase-annotation-candidates.json').read_bytes());exacts=json.loads((HOME/'new-exact-annotation-candidates.json').read_bytes())
revised={6:['python-c12-a:p7','python-c18-a:p3'],12:['python-c04-a:p2','python-c04-a:p3','python-c04-b:p10'],16:['python-c13-b:p1','python-c13-b:p2'],43:['bayes-c08-a:p9']}
extras={3:['python-c13-a:p8'],13:['python-c02-b:p4'],14:['python-c04-b:p4'],15:['python-c14-a:p10'],25:['stats-c09-a:p10'],29:['stats-c12-a:p3'],48:['bayes-c03-a:p3'],50:['bayes-c12-b:p1']}
reasons={
 'python-c01-b:p4':'Defines floating-point values, explaining the type of the decimal-form division example.',
 'python-c10-a:p2':'Explicitly defines the mapping from number-word keys to integer values.',
 'python-c11-a:p3':'Shows that tuple item assignment raises TypeError and that list-mutating methods are absent.',
 'python-c04-a:p3':'Demonstrates direct make_turtle/forward/left calls without a module prefix.',
 'python-c04-b:p10':'Demonstrates importing individual turtle functions with a from-import statement.',
 'python-c13-a:p8':'States that f-string expressions in braces are converted to strings and demonstrates composite values.',
 'python-c02-b:p4':'Shows an invalid variable name producing SyntaxError immediately.',
 'python-c04-b:p4':'Explains that docstring parameter effects and types are part of interface documentation.',
 'python-c14-a:p8':'Explicitly identifies missing carry handling when seconds or minutes exceed their valid range.',
 'python-c14-a:p10':'Shows the corrected time calculation accepting overflowing minute/second arguments.',
 'python-c13-b:p2':'Shows shelve.open returning the shelf mapping object used by the caption example.',
 'stats-c05-a:p9':'Defines the event rate and computes it as the reciprocal of the simulated event-time mean.',
 'stats-c09-a:p10':'Labels the plotted statistic as an absolute difference in standard deviations.',
 'stats-c12-a:p3':'Explains overlapping consecutive time windows and computing a mean for each window.',
 'stats-c03-b:p1':'Downloads the same NSFG dictionary and compressed data file pair.',
 'stats-c04-b:p1':'Names the .dct dictionary and .dat.gz record files passed to read_stata.',
 'python-c18-a:p3':'Shows the literal set difference that retains document words absent from the reference word list.',
 'bayes-c03-a:p3':'Explains the Pmf inheritance from Pandas Series, supporting the allowed indexed-quantity types.',
 'bayes-c12-b:p1':'Demonstrates computing the feature mean and covariance used by the per-species multivariate normal models.',
}
questions=[]
for i,row in enumerate(paras,1):
 keys=revised.get(i,row['candidate_relevant']);keys=sorted(set(keys+extras.get(i,[])));assert 1<=len(keys)<=5
 relevant=[]
 for key in keys:
  c=corpus['chunks'][key];reason=reasons.get(key,'Directly states or demonstrates this requested fact: '+row['answer_summary'])
  relevant.append(dict(document_key=c['document_key'],chunk_key=key,quote_sha256=c['quote_sha256'],reason=reason))
 questions.append(dict(id=row['id'],kind='paraphrase',query=row['query'],answer_summary=row['answer_summary'],relevant=relevant,absence_reason=None))
for row in exacts:
 relevant=[dict(document_key=corpus['chunks'][k]['document_key'],chunk_key=k,quote_sha256=corpus['chunks'][k]['quote_sha256'],reason='Contains the complete exact requested course quotation; all literal occurrences in the frozen1000 paragraphs are included.') for k in row['candidate_relevant']]
 questions.append(dict(id=row['id'],kind='exact',query=row['query'],answer_summary=row['answer_summary'],relevant=relevant,absence_reason=None))
none=runpy.run_path(str(HOME/'new-no-answer.py'))['ROWS']
for i,(stratum,query,absence,terms) in enumerate(none,1):questions.append(dict(id='fresh-n'+str(i).zfill(2),kind='no_answer',query=query,answer_summary=None,relevant=[],absence_reason=absence+' Near-domain stratum: '+stratum+'. An answer must be stated by the frozen excerpts; a newly inferred result or implementation assumption is insufficient.'))
old_queries={sha(q['query'].encode()) for p in ['document-parser/testdata/semantic-v2/formal-questions.json','document-parser/testdata/semantic-v2/development-questions.json'] for q in json.loads((ROOT/p).read_bytes())['questions']}
assert all(sha(q['query'].encode()) not in old_queries for q in questions)
bundle=dict(format_version=1,id='semantic-v3-fresh-formal-20261122',owner='小张',status='owner-frozen-formal-only',cohort='formal',created_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),corpus_archive_sha256=corpus['archive_sha256'],scenarios=['DI-SC-20','DI-SC-21','DI-SC-22','DI-SC-23'],annotation_policy='Authored after development-only refusal policy01780bdd was selected and before any ranking/model query on these100 questions. Gold is not embedded. Primary evidence was selected by frozen SHA rules without model or old formal scores. Additional direct support was reviewed by whole-corpus literal/concept queries and neighboring passages; topical mentions, question-only text and context without an answer are excluded. All exact literal occurrences are included. No-answer requires a reported answer in this excerpt collection, not a hypothetical calculation. The same owner authors and verifies; no independent human review is claimed.',partition_policy='New100 query strings are SHA-disjoint from prior formal100 and development20. Same unchanged100 documents/1000 authoritative source paragraphs. Fifty paraphrases across18Python/16Stats/16Bayes primary documents; thirty exact queries across ten documents per topic, separate from paraphrase primary documents. Twenty nearby no-answer questions have five each numerical counterfactual, unspecified platform/method, missing empirical measurement and missing context/guarantee. Primary selected paraphrase chunks exclude old gold source keys; genuinely relevant additional evidence is retained even when an old question used it. The policy and all quality/performance targets are fixed before this cohort; no subsequent retuning based on its results.',questions=questions)
question_hash=ev.validate_questions(bundle,corpus);path='document-parser/testdata/semantic-v3/formal-questions.json';raw=(json.dumps(bundle,ensure_ascii=False,indent=2)+'\n').encode();atomic(path,raw)
evidence=[]
for name in ('new-cohort-selection-precommit.json','new-paraphrases.py','new-no-answer.py','new-paraphrase-candidates.json','new-paraphrase-annotation-candidates.json','new-exact-annotation-candidates.json','freeze-new-cohort.py'):
 content=(HOME/name).read_bytes();dest='reports/changes/04E/semantic-refusal-development/'+name;atomic(dest,content);evidence.append(dict(path=dest,sha256=sha(content)))
gold={'status':'owner-frozen-fresh-formal-cohort-v3-not-executed','authority':'用户明确允许开发集改进后以新未见正式题复验；上一轮失败/全部费用/unknown和标记保留。','policy_id':'01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee','questions':{'path':path,'sha256':sha(raw),'semantic_sha256':question_hash,'counts':{'paraphrase':50,'exact':30,'no_answer':20}},'corpus':{'path':contract['corpus'],'sha256':corpus['archive_sha256'],'documents':100,'chunks':1000,'new_embedding_inputs':0},'development_inputs':'原6文档/338段/20题向量，仅开发选择、无新模型发送。','normalization_boundary_recheck':'最终Go/Python数值规范化与开发40行一致，9/10正确无答案、Recall5仍0.64/MRR10仍0.85；不代表正式通过。','independence':'同负责人出题和标注，未冒称独立人员盲审；冻结前无新题排序/模型结果。仅查询字符串完全新，语料仍同，新增支持出处可能与历史题重叠。','no_answer_review':'审查相关课程节选，并对所求方法/条件组合作全文核对；未匹配仅作为辅助，不把字符串缺失本身当语义证明。20条逐题缺失理由保留在gold。','targets':{'hybrid_recall5':.85,'hybrid_mrr10':.75,'paraphrase_gain':.10,'exact_recall5':.90,'correct_empty':18,'p95_ms':6000},'execution':{'keyword_baseline_queries':100,'vector_queries':100,'hybrid_queries':100,'warmups':6,'automatic_retry':False,'supplier_model_unchanged':True,'maximum_new_provider_calls':206,'budget_total_micro_cny':20000000},'evidence':evidence}
atomic('docs/contracts/semantic-v1/fresh-formal-cohort-v3.json',json.dumps(gold,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'questions_file_sha256':sha(raw),'question_set_sha256':question_hash,'new_queries':100,'prior_query_overlap':0,'provider_calls':0}))
