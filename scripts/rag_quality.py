"""RQ-01/02: offline, fail-closed RAG evaluation; never calls a model.

Units are integer micro-yuan. Source text and answers stay in input evidence;
the public report contains aggregate metrics and synthetic question IDs only.
Human annotations are evidence inputs, not an automated truth detector.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import random
import re
import statistics
import unicodedata


class InvalidEvidence(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise InvalidEvidence(message)


def integer(value, minimum=0):
    return type(value) is int and value >= minimum


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                    separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def text_digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def normalized(value):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', value).casefold())


def near_duplicate(left, right):
    a, b = normalized(left), normalized(right)
    if a == b:
        return True
    if min(len(a), len(b)) < 12:
        return False
    x = {a[i:i+3] for i in range(len(a)-2)}
    y = {b[i:i+3] for i in range(len(b)-2)}
    return len(x & y) / len(x | y) >= .85


def percentile(values, fraction):
    require(bool(values), 'empty latency population')
    return sorted(values)[max(0, math.ceil(len(values)*fraction)-1)]


def mean(values):
    return statistics.fmean(values) if values else None


def validate_dataset(data, *, formal=False):
    require(data.get('schema') == 'rag-quality-v1', 'unknown dataset schema')
    require(isinstance(data.get('version'), str) and data['version'], 'missing dataset version')
    sources, questions = {}, {}
    families = {}
    for source in data['sources']:
        require(isinstance(source['id'], str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}', source['id']), 'invalid source ID')
        require(source['id'] not in sources, 'duplicate source ID')
        require(source['split'] in ('development', 'formal'), 'invalid source split')
        require(source['family'] and source['license'] and source['text'], 'missing source provenance')
        require(integer(source['version'], 1), 'invalid source version')
        require(families.setdefault(source['family'], source['split']) == source['split'],
                'source family crosses development/formal boundary')
        sources[source['id']] = source
    for a in sources.values():
        if a['split'] != 'development':
            continue
        for b in sources.values():
            if b['split'] == 'formal':
                require(not near_duplicate(a['text'], b['text']), 'duplicate source content crosses split')
    for q in data['questions']:
        require(isinstance(q['id'], str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}', q['id']), 'invalid question ID')
        require(q['id'] not in questions, 'duplicate question ID')
        require(q['split'] in ('development', 'formal'), 'invalid question split')
        require(q['family'] and normalized(q['query']), 'missing query provenance')
        require(families.setdefault(q['family'], q['split']) == q['split'],
                'question family crosses development/formal boundary')
        require(q['kind'] in ('paraphrase', 'exact', 'multi', 'table', 'unanswerable'), 'invalid question kind')
        require(len(q['allowed_sources']) == len(set(q['allowed_sources'])), 'duplicate allowed source')
        require(all(s in sources and sources[s]['split'] == q['split'] for s in q['allowed_sources']),
                'unknown or cross-split allowed source')
        require(len(q['points']) == len(set(q['points'])), 'duplicate answer point')
        if q['kind'] == 'unanswerable':
            require(not q['gold'] and not q['points'] and q['refusal_reason'], 'invalid refusal gold')
        else:
            require(1 <= len(q['gold']) <= 5 and q['points'], 'missing answer/evidence gold')
        gold_keys = set()
        for g in q['gold']:
            require(g['source_id'] in q['allowed_sources'], 'gold outside allowed sources')
            source = sources[g['source_id']]
            require(integer(g['start']) and integer(g['end'], 1) and
                    g['start'] < g['end'] <= len(source['text']), 'invalid gold span')
            require(type(g['relevance']) is int and 1 <= g['relevance'] <= 3, 'invalid relevance grade')
            key = (g['source_id'], g['start'], g['end'])
            require(key not in gold_keys, 'duplicate gold span')
            gold_keys.add(key)
        questions[q['id']] = q
    require(bool(questions), 'empty dataset')
    dev = [q for q in questions.values() if q['split'] == 'development']
    test = [q for q in questions.values() if q['split'] == 'formal']
    for a in dev:
        for b in test:
            require(not near_duplicate(a['query'], b['query']), 'duplicate/near-duplicate query crosses split')
    if formal:
        require(len(dev) == 40 and len(test) == 100, 'formal evaluation requires frozen 40/100 questions')
        require({k: sum(q['kind'] == k for q in test) for k in
                 ('paraphrase', 'exact', 'multi', 'table', 'unanswerable')} ==
                dict(paraphrase=40, exact=20, multi=10, table=10, unanswerable=20), 'formal strata differ')
    return sources, questions


def retrieval(q, results):
    """Each gold evidence contributes at most once even if overlapping hits repeat."""
    found, grades, first = set(), [], None
    for rank, hit in enumerate(results[:10], 1):
        matches = {i for i, g in enumerate(q['gold']) if g['source_id'] == hit['source_id']
                   and hit['start'] <= g['start'] and hit['end'] >= g['end']}
        new = matches - found
        grade = max((q['gold'][i]['relevance'] for i in new), default=0)
        if new and first is None:
            first = rank
        found.update(matches)
        grades.append(grade)
        if rank == 5:
            top5 = set(found)
    if len(results) < 5:
        top5 = set(found)
    ideal = sorted((g['relevance'] for g in q['gold']), reverse=True)
    dcg = sum((2**g-1)/math.log2(i+2) for i, g in enumerate(grades))
    idcg = sum((2**g-1)/math.log2(i+2) for i, g in enumerate(ideal[:10]))
    return dict(recall_at_5=len(top5)/len(q['gold']), mrr_at_10=1/first if first else 0,
                ndcg_at_10=dcg/idcg if idcg else 0)


def evaluate(data, run, *, formal=False):
    sources, questions = validate_dataset(data, formal=formal)
    require(run['dataset_sha256'] == digest(data), 'dataset differs from frozen SHA')
    require(run['split'] in ('development', 'formal'), 'invalid run split')
    require(not formal or run['split'] == 'formal', 'formal mode requires formal split')
    require(run['mode'] in ('keyword', 'vector', 'hybrid', 'candidate'), 'invalid retrieval mode')
    require(isinstance(run['batch_id'], str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}', run['batch_id']), 'invalid comparison batch')
    require(isinstance(run['configuration_sha256'], str) and re.fullmatch('[a-f0-9]{64}', run['configuration_sha256']), 'configuration must be frozen')
    require(type(run['query_cache']) is bool, 'cache state must be explicit')
    expected = {key: q for key, q in questions.items() if q['split'] == run['split']}
    rows = run['rows']
    require(len(rows) == len(expected) and {r['question_id'] for r in rows} == set(expected),
            'missing, repeated or unexpected sample; failures must remain')
    metrics, effective, times, failures, annotations = [], [], [], [], set()
    charged = held = input_tokens = output_tokens = missing_usage = successful = timeouts = 0
    no_answer_correct = answer_correct = answer_total = supported = claims_total = 0
    citations = source_matches = wrong_citations = leaks = scored_answers = cited_claims = 0
    unsupported_cited_claims = 0
    per_question = []
    for row in rows:
        q = expected[row['question_id']]
        require(type(row['duration_ms']) in (int, float) and math.isfinite(row['duration_ms']) and
                row['duration_ms'] >= 0, 'invalid elapsed time')
        times.append(row['duration_ms'])
        require(type(row['valid_response']) is bool and integer(row['status']) and
                row['status'] <= 599, 'invalid response status')
        ok = row['status'] == 200 and row['valid_response']
        successful += ok
        require(row['failure_kind'] in (None, 'timeout', 'http', 'contract', 'cancelled', 'transport'),
                'invalid failure category')
        require((row['failure_kind'] is None) == ok, 'failure category conflicts with response')
        timeouts += row['failure_kind'] == 'timeout'
        bill = row['billing']
        require(bill['state'] in ('settled', 'unknown', 'not_sent') and
                integer(bill['reserved_units']), 'invalid billing record')
        if bill['state'] == 'unknown':
            require(bill['charged_units'] is None and bill['reserved_units'] > 0,
                    'unknown charge must retain reservation')
            held += bill['reserved_units']
        elif bill['state'] == 'not_sent':
            require(bill['charged_units'] == 0 and bill['reserved_units'] == 0 and row['usage'] is None,
                    'unsent request cannot have usage or charges')
            require(not ok or run['mode'] == 'keyword', 'successful model query cannot be unsent')
        else:
            require(integer(bill['charged_units']) and bill['charged_units'] <= bill['reserved_units'],
                    'unaccounted billing overrun')
            charged += bill['charged_units']
        usage = row['usage']
        if usage is None:
            missing_usage += bill['state'] != 'not_sent'
        else:
            require(integer(usage['input_tokens']) and integer(usage['output_tokens']), 'invalid usage')
            input_tokens += usage['input_tokens']
            output_tokens += usage['output_tokens']
        hit_ok, unique = [], set()
        for hit in row['results']:
            key = (hit['source_id'], hit['version'], hit['start'], hit['end'])
            require(key not in unique, 'duplicate ranked hit')
            unique.add(key)
            citations += 1
            allowed = hit['source_id'] in q['allowed_sources']
            leaks += not allowed
            source = sources.get(hit['source_id'])
            valid = (allowed and source is not None and integer(hit['start']) and integer(hit['end'], 1)
                     and hit['start'] < hit['end'] <= len(source['text']) and
                     integer(hit['version'], 1) and hit['version'] == source['version'] and
                     hit['quote'] == source['text'][hit['start']:hit['end']])
            source_matches += bool(valid)
            wrong_citations += not valid
            if valid:
                hit_ok.append(hit)
        # Invalid citations invalidate the row; never remove them then improve its ranking.
        valid_hits = len(hit_ok) == len(row['results'])
        measure = retrieval(q, row['results']) if ok and valid_hits and q['gold'] else None
        if q['gold']:
            effective.append(measure['recall_at_5'] if measure else 0)
            if measure:
                metrics.append(measure)
        review, answer = row['review'], row['answer']
        reviewed = False
        wrong_evidence = 0
        if review is not None:
            require(answer is not None and review['answer_sha256'] == digest(answer), 'answer changed after review')
            require(review['method'] in ('rule', 'codex-reviewed', 'independent-human', 'model-only') and
                    review['reviewer'] and review['rationale'], 'review provenance missing')
            annotations.add(review['method'])
            require(type(answer['refused']) is bool and isinstance(answer['text'], str), 'invalid answer')
            points = review['point_judgments']
            require(len(points) == len(q['points']) and {p['point_id'] for p in points} == set(q['points']),
                    'missing/duplicate answer point judgment')
            require(all(type(p['correct']) is bool for p in points), 'invalid answer point judgment')
            require(not answer['refused'] or not any(p['correct'] for p in points),
                    'refused answer cannot satisfy an answer point')
            require(type(review['refusal_correct']) is bool, 'missing refusal judgment')
            require(not review['refusal_correct'] or q['kind'] == 'unanswerable' and answer['refused'],
                    'refusal judgment contradicts answer')
            require(isinstance(review['claims'], list), 'missing claim assessment')
            require(type(review['claims_complete']) is bool, 'claim coverage must be reviewed explicitly')
            for claim in review['claims']:
                require(claim['text'] and type(claim['supported']) is bool and claim['reason'], 'invalid claim review')
                require(all(integer(i) and i < len(row['results']) for i in claim['citation_indexes']),
                        'claim cites nonexistent evidence')
                require(not claim['supported'] or claim['citation_indexes'], 'supported claim requires evidence')
            reviewed = ok and valid_hits and review['method'] != 'model-only' and review['claims_complete']
            if q['gold']:
                reviewed = reviewed and (bool(review['claims']) or answer['refused'])
            if reviewed:
                scored_answers += 1
                answer_correct += sum(p['correct'] for p in points)
                answer_total += len(points)
                claims_total += len(review['claims'])
                cited_claims += sum(bool(c['citation_indexes']) for c in review['claims'])
                supported += sum(c['supported'] for c in review['claims'])
                wrong_evidence = sum(bool(c['citation_indexes']) and not c['supported'] for c in review['claims'])
                unsupported_cited_claims += wrong_evidence
                no_answer_correct += q['kind'] == 'unanswerable' and review['refusal_correct']
        if not ok or not valid_hits or not reviewed or wrong_evidence:
            failures.append(dict(question_id=q['id'], request_failed=not ok,
                                 citation_failed=not valid_hits, answer_unscored=not reviewed,
                                 unsupported_cited_claims=wrong_evidence))
        per_question.append(dict(question_id=q['id'], answerable=bool(q['gold']), effective_recall=measure['recall_at_5'] if measure else 0,
                                 mrr=measure['mrr_at_10'] if measure else 0, duration_ms=row['duration_ms']))
    no_answer_total = sum(not q['gold'] for q in expected.values())
    retrieval_summary = {key: mean([m[key] for m in metrics]) for key in
                         ('recall_at_5', 'mrr_at_10', 'ndcg_at_10')}
    retrieval_summary.update(scored_answerable=len(metrics), total_answerable=len(effective),
                             service_effective_recall_at_5=mean(effective))
    complete = successful == len(rows) and not wrong_citations and scored_answers == len(rows)
    correctness = answer_correct/answer_total if answer_total else None
    support = supported/claims_total if claims_total else None
    p95 = percentile(times, .95)
    thresholds = (formal and complete and not run['query_cache'] and
                  retrieval_summary['recall_at_5'] >= .85 and retrieval_summary['mrr_at_10'] >= .85 and
                  no_answer_correct >= 18 and successful >= 99 and correctness is not None and correctness >= .85
                  and support is not None and support >= .95 and not leaks and not unsupported_cited_claims and
                  max(times) <= 11000 and p95 <= (6000 if run['mode'] == 'vector' else 8000))
    return dict(schema='rag-quality-report-v1', dataset_sha256=digest(data), run_sha256=digest(run),
                batch_id=run['batch_id'], configuration_sha256=run['configuration_sha256'],
                mode=run['mode'], split=run['split'], query_cache=run['query_cache'], samples=len(rows),
                formal=formal, quality_complete=complete, proposal_absolute_thresholds_passed=bool(thresholds),
                automatic_release_allowed=False, review_methods=sorted(annotations), retrieval=retrieval_summary,
                availability=dict(successful=successful, failed=len(rows)-successful, timeouts=timeouts,
                                  success_rate=successful/len(rows), timeout_rate=timeouts/len(rows)),
                latency=dict(p50_ms=percentile(times,.5), p95_ms=p95, maximum_ms=max(times), denominator=len(rows)),
                answers=dict(scored=scored_answers, correct_points=answer_correct, judged_points=answer_total,
                             point_correctness=correctness, supported_claims=supported, claims=claims_total,
                             evidence_support=support, citation_support=supported/cited_claims if cited_claims else None,
                             cited_claims=cited_claims, correct_refusals=no_answer_correct, refusal_total=no_answer_total),
                citations=dict(checked=citations, exact_matches=source_matches, wrong=wrong_citations,
                               unsupported_claims=unsupported_cited_claims, leaks=leaks),
                cost=dict(charged_units=charged, held_units=held, input_tokens=input_tokens,
                          output_tokens=output_tokens, missing_usage=missing_usage),
                failures=failures, per_question=per_question)


def paired_interval(baseline, candidate, key, *, resamples=2000, seed=20261201):
    """Paired query bootstrap, descriptive CI; not a significance claim."""
    require(baseline['dataset_sha256'] == candidate['dataset_sha256'] and
            baseline['split'] == candidate['split'] and baseline['batch_id'] == candidate['batch_id'],
            'comparison populations or batches differ')
    require(integer(resamples, 100), 'too few bootstrap resamples')
    aa = {r['question_id']: r for r in baseline['per_question']}
    bb = {r['question_id']: r for r in candidate['per_question']}
    require(set(aa) == set(bb) and aa, 'incomplete paired comparison')
    require(all(aa[q]['answerable'] == bb[q]['answerable'] for q in aa), 'paired strata differ')
    selected = [q for q in aa if key not in ('effective_recall', 'mrr') or aa[q]['answerable']]
    require(bool(selected), 'no answerable paired samples')
    a = {q: aa[q][key] for q in selected}; b = {q: bb[q][key] for q in selected}
    deltas = [b[k]-a[k] for k in sorted(a)]
    rng = random.Random(seed)
    draws = [statistics.fmean(rng.choices(deltas, k=len(deltas))) for _ in range(resamples)]
    return dict(metric=key, population='answerable' if key in ('effective_recall','mrr') else 'all',
                pairs=len(deltas), mean_delta=mean(deltas), lower95=percentile(draws,.025),
                upper95=percentile(draws,.975), resamples=resamples, seed=seed)


def markdown(report):
    r, a, l, c = (report[k] for k in ('retrieval', 'availability', 'latency', 'cost'))
    def pct(v):
        return '不可评分' if v is None else f'{v:.2%}'
    return '\n'.join([
        '# RAG 质量报告', '', f"样本 {report['samples']}；模式 {report['mode']}；正式集：{report['formal']}。",
        f"完整质量可评分：{report['quality_complete']}；绝对门槛：{report['proposal_absolute_thresholds_passed']}。",
        '本报告不自动批准发布；仍须核对原04E要求、同轮收益、权限和用户流程。', '',
        '| 指标 | 结果 |', '| --- | --- |',
        f"| HTTP有效成功 | {a['successful']}/{report['samples']} |",
        f"| 超时 | {a['timeouts']}/{report['samples']} |",
        f"| Recall@5（可评分题） | {pct(r['recall_at_5'])}；{r['scored_answerable']}/{r['total_answerable']}题 |",
        f"| MRR@10 / nDCG@10 | {pct(r['mrr_at_10'])} / {pct(r['ndcg_at_10'])} |",
        f"| 服务级有效Recall@5（失败计0） | {pct(r['service_effective_recall_at_5'])} |",
        f"| 全样本p50 / p95 / 最大耗时 | {l['p50_ms']:.3f} / {l['p95_ms']:.3f} / {l['maximum_ms']:.3f} ms |",
        f"| 回答要点 / 证据支持 | {pct(report['answers']['point_correctness'])} / {pct(report['answers']['evidence_support'])} |",
        f"| 已确认 / 未确认占用 | {c['charged_units']/1000000:.6f} / {c['held_units']/1000000:.6f} 元 |",
        f"| 输入 / 输出tokens；缺usage记录 | {c['input_tokens']} / {c['output_tokens']}；{c['missing_usage']} |", '',
        '评阅来源：' + ', '.join(report['review_methods']) + '。Codex评阅不等于独立盲审；模型单独评分不计完整质量。',
        '近似题检查覆盖规范化文本和高重合三字片段；语义改写还必须依靠资料家族标注及人工审阅。', '',
        '失败样本：' + (', '.join(r['question_id'] for r in report['failures']) or '无'), '',
        f"冻结数据SHA256：`{report['dataset_sha256']}`", f"运行SHA256：`{report['run_sha256']}`", ''])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dataset', type=Path)
    parser.add_argument('run', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--formal', action='store_true')
    args = parser.parse_args()
    data, run = (json.loads(p.read_text(encoding='utf-8')) for p in (args.dataset, args.run))
    report = evaluate(data, run, formal=args.formal)
    # Refuse overwrite: historical failed evidence is immutable.
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8')
    (args.output/'report.md').write_text(markdown(report), encoding='utf-8')
    print(json.dumps(dict(samples=report['samples'], quality_complete=report['quality_complete'],
                          formal_pass=report['proposal_absolute_thresholds_passed'])))
    return 0 if report['quality_complete'] and (not args.formal or report['proposal_absolute_thresholds_passed']) else 1


if __name__ == '__main__':
    raise SystemExit(main())
