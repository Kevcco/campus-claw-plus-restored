"""RQ-01/02 destructive checks: honest denominators, evidence and frozen splits."""
import copy
import math
import unittest

from rag_quality import (InvalidEvidence, digest, evaluate, markdown, paired_interval,
                         retrieval, validate_dataset)


def fixture():
    sources = [dict(id='lesson', family='length', split='development', version=1,
                    text='一米等于一百厘米。376厘米等于3.76米。', license='CC0 synthetic fixture'),
               dict(id='other', family='other-class', split='development', version=1,
                    text='这是另一个班级的私有资料。', license='CC0 synthetic fixture')]
    q = dict(id='length-1', split='development', family='length', kind='exact', query='376厘米等于多少米？',
             allowed_sources=['lesson'], gold=[dict(source_id='lesson', start=9, end=22, relevance=3)],
             points=['result'], refusal_reason='')
    no = dict(id='missing-1', split='development', family='missing', kind='unanswerable',
              query='这份资料的作者家住哪里？', allowed_sources=['lesson'], gold=[], points=[],
              refusal_reason='资料没有作者住址。')
    data = dict(schema='rag-quality-v1', version='unit-test-only', sources=sources, questions=[q, no])
    hit = dict(source_id='lesson', version=1, start=9, end=22, quote=sources[0]['text'][9:22])
    answer = dict(text='376厘米等于3.76米。', refused=False)
    row = dict(question_id=q['id'], status=200, valid_response=True, duration_ms=1000,
               failure_kind=None, results=[hit], answer=answer,
               review=dict(method='codex-reviewed', reviewer='synthetic-test', rationale='逐项核对金标和原文',
                           answer_sha256=digest(answer), point_judgments=[dict(point_id='result', correct=True)],
                           refusal_correct=False, claims_complete=True, claims=[dict(text=answer['text'], supported=True,
                                                              citation_indexes=[0], reason='原文直接给出换算结果')]),
               usage=dict(input_tokens=15, output_tokens=0),
               billing=dict(state='settled', reserved_units=100, charged_units=30))
    no_row = copy.deepcopy(row)
    no_row.update(question_id=no['id'], results=[], answer=dict(text='资料未提供作者住址。', refused=True))
    no_row['review'].update(answer_sha256=digest(no_row['answer']), point_judgments=[], claims=[], refusal_correct=True)
    run = dict(dataset_sha256=digest(data), configuration_sha256=digest({'scope':'unit-test-only'}),
               batch_id='unit-fixture', split='development', mode='hybrid', query_cache=False, rows=[row, no_row])
    return data, run


class QualityTests(unittest.TestCase):
    def test_full_fixture_is_not_formal_or_release_approval(self):
        d, r = fixture()
        report = evaluate(d, r)
        self.assertTrue(report['quality_complete'])
        self.assertFalse(report['proposal_absolute_thresholds_passed'])
        self.assertFalse(report['automatic_release_allowed'])
        self.assertEqual(report['retrieval']['recall_at_5'], 1)
        self.assertEqual(report['cost']['charged_units'], 60)
        self.assertEqual(report['answers']['correct_refusals'], 1)
        self.assertIn('Codex评阅不等于独立盲审', markdown(report))
        with self.assertRaises(InvalidEvidence): evaluate(d, r, formal=True)

    def test_timeout_is_not_successful_refusal_and_remains_in_latency_cost(self):
        d, r = fixture()
        row = r['rows'][1]
        row.update(status=504, valid_response=False, duration_ms=10283, failure_kind='timeout',
                   usage=None, billing=dict(state='unknown', reserved_units=700, charged_units=None))
        report = evaluate(d, r)
        self.assertFalse(report['quality_complete'])
        self.assertEqual(report['answers']['correct_refusals'], 0)
        self.assertEqual(report['latency']['p95_ms'], 10283)
        self.assertEqual(report['availability']['success_rate'], .5)
        self.assertEqual(report['availability']['timeout_rate'], .5)
        self.assertEqual(report['cost']['held_units'], 700)
        self.assertEqual(report['cost']['missing_usage'], 1)

    def test_dropped_or_duplicated_failures_rejected(self):
        for mutate in (lambda r: r['rows'].pop(), lambda r: r['rows'].__setitem__(1, r['rows'][0])):
            d, r = fixture(); mutate(r)
            with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_changed_freeze_rejected(self):
        d, r = fixture(); d['questions'][0]['query'] += '求解'
        with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_answer_changed_after_review_rejected(self):
        d, r = fixture(); r['rows'][0]['answer']['text'] = '376米'
        with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_invalid_latency_and_usage_rejected(self):
        for value in (math.nan, math.inf, -1, True):
            d, r = fixture(); r['rows'][0]['duration_ms'] = value
            with self.assertRaises(InvalidEvidence): evaluate(d, r)
        d, r = fixture(); r['rows'][0]['usage']['input_tokens'] = -1
        with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_unknown_cannot_be_zero_charge(self):
        for bill in (dict(state='unknown', reserved_units=500, charged_units=0),
                     dict(state='unknown', reserved_units=0, charged_units=None),
                     dict(state='settled', reserved_units=20, charged_units=21)):
            d, r = fixture(); r['rows'][0]['billing'] = bill
            with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_unsent_success_for_model_cannot_be_free(self):
        d, r = fixture(); r['rows'][0].update(usage=None, billing=dict(state='not_sent', reserved_units=0, charged_units=0))
        with self.assertRaises(InvalidEvidence): evaluate(d, r)
        r['mode'] = 'keyword'
        self.assertTrue(evaluate(d, r)['quality_complete'])

    def test_wrong_source_version_or_quote_prevents_pass_without_promoting_ranks(self):
        for mutate in (lambda h: h.update(version=2), lambda h: h.update(quote='伪造文字'),
                       lambda h: h.update(start=0)):
            d, r = fixture(); mutate(r['rows'][0]['results'][0])
            report = evaluate(d, r)
            self.assertFalse(report['quality_complete'])
            self.assertEqual(report['citations']['wrong'], 1)
            self.assertEqual(report['retrieval']['service_effective_recall_at_5'], 0)

    def test_valid_quote_from_other_class_is_leak(self):
        d, r = fixture(); s = d['sources'][1]
        r['rows'][0]['results'][0] = dict(source_id=s['id'], version=1, start=0, end=len(s['text']), quote=s['text'])
        report = evaluate(d, r)
        self.assertEqual(report['citations']['leaks'], 1)
        self.assertFalse(report['quality_complete'])
        self.assertNotIn(s['text'], str(report))

    def test_model_only_annotation_does_not_count_as_complete(self):
        d, r = fixture(); r['rows'][0]['review']['method'] = 'model-only'
        self.assertFalse(evaluate(d, r)['quality_complete'])
        d, r = fixture(); r['rows'][0]['review']['claims_complete'] = False
        self.assertFalse(evaluate(d, r)['quality_complete'])

    def test_source_bytes_do_not_prove_claim_support(self):
        d, r = fixture(); review = r['rows'][0]['review']
        review['claims'][0].update(supported=False, reason='字节匹配但结论并非该证据支持')
        report = evaluate(d, r)
        self.assertEqual(report['citations']['exact_matches'], 1)
        self.assertEqual(report['answers']['evidence_support'], 0)
        self.assertEqual(report['citations']['unsupported_claims'], 1)

    def test_wrong_refusal_counts_as_wrong_answer_not_unscored(self):
        d, r = fixture(); row = r['rows'][0]
        row['answer'] = dict(text='无法根据资料回答。', refused=True)
        row['review'].update(answer_sha256=digest(row['answer']), claims=[],
                             point_judgments=[dict(point_id='result', correct=False)])
        report = evaluate(d, r)
        self.assertTrue(report['quality_complete'])
        self.assertEqual(report['answers']['judged_points'], 1)
        self.assertEqual(report['answers']['point_correctness'], 0)
        row['review']['point_judgments'][0]['correct'] = True
        with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_missing_point_or_nonexistent_claim_reference_rejected(self):
        for mutate in (lambda rev: rev.update(point_judgments=[]),
                       lambda rev: rev['claims'][0].update(citation_indexes=[3]),
                       lambda rev: rev['claims'][0].update(citation_indexes=[])):
            d, r = fixture(); mutate(r['rows'][0]['review'])
            with self.assertRaises(InvalidEvidence): evaluate(d, r)

    def test_duplicate_rank_or_gold_cannot_inflate_score(self):
        d, r = fixture(); r['rows'][0]['results'] *= 2
        with self.assertRaises(InvalidEvidence): evaluate(d, r)
        d, r = fixture(); d['questions'][0]['gold'] *= 2
        with self.assertRaises(InvalidEvidence): validate_dataset(d)

    def test_normalized_and_near_duplicate_split_rejected(self):
        for query in ('３７６厘米等于多少米？？', '请仔细计算这个长度三百七十六厘米换算为米是多少呢'):
            d, r = fixture()
            if len(query) > 20:
                d['questions'][0]['query'] = query[:-1]
            other = copy.deepcopy(d['questions'][1])
            other.update(id='formal-1', family='other-formal', split='formal', allowed_sources=[], query=query)
            d['questions'].append(other)
            with self.assertRaises(InvalidEvidence): validate_dataset(d)

    def test_family_leak_even_when_query_wording_different(self):
        d, r = fixture(); q = copy.deepcopy(d['questions'][1])
        q.update(id='formal-1', split='formal', family='length', allowed_sources=[], query='完全不同的问法')
        d['questions'].append(q)
        with self.assertRaises(InvalidEvidence): validate_dataset(d)

    def test_copying_same_source_into_another_family_does_not_bypass_split(self):
        d, r = fixture(); s = copy.deepcopy(d['sources'][0])
        s.update(id='formal-source', family='fake-new-family', split='formal')
        d['sources'].append(s)
        with self.assertRaises(InvalidEvidence): validate_dataset(d)

    def test_formal_strata_complete_run_and_hard_deadline(self):
        # Synthetic metric fixture only, never used as project quality corpus.
        d, run = fixture(); base = copy.deepcopy(d); rows = []; d['questions'] = []
        d['sources'] = [dict(base['sources'][0], id='formal-source', family='formal-family',
                             split='formal', text='x'*22)]
        import hashlib
        for n in range(140):
            formal = n >= 40
            kind = ('paraphrase' if n < 80 else 'exact' if n < 100 else 'multi' if n < 110 else
                    'table' if n < 120 else 'unanswerable') if formal else 'unanswerable'
            q = copy.deepcopy(base['questions'][0 if kind != 'unanswerable' else 1])
            q.update(id='q'+str(n), query=hashlib.sha256(str(n).encode()).hexdigest(), kind=kind,
                     family='formal-family' if formal else 'dev-family', split='formal' if formal else 'development',
                     allowed_sources=['formal-source'] if formal else [])
            if q['gold']: q['gold'][0]['source_id'] = 'formal-source'
            d['questions'].append(q)
            if formal:
                row = copy.deepcopy(run['rows'][0 if q['gold'] else 1]); row['question_id'] = q['id']
                if row['results']:
                    row['results'][0].update(source_id='formal-source', quote='x'*13)
                rows.append(row)
        run.update(dataset_sha256=digest(d), split='formal', rows=rows)
        self.assertTrue(evaluate(d, run, formal=True)['proposal_absolute_thresholds_passed'])
        run['rows'][0]['review']['claims'][0]['supported'] = False
        report = evaluate(d, run, formal=True)
        self.assertGreater(report['answers']['evidence_support'], .95)
        self.assertFalse(report['proposal_absolute_thresholds_passed'])
        run['rows'][0]['review']['claims'][0]['supported'] = True
        run['rows'][-1]['duration_ms'] = 11001
        self.assertFalse(evaluate(d, run, formal=True)['proposal_absolute_thresholds_passed'])
        run['rows'][-1]['duration_ms'] = 1000; run['query_cache'] = True
        self.assertFalse(evaluate(d, run, formal=True)['proposal_absolute_thresholds_passed'])

    def test_report_does_not_export_source_or_model_answer(self):
        d, r = fixture(); report = evaluate(d, r)
        import json
        for output in (json.dumps(report, ensure_ascii=False), markdown(report)):
            self.assertNotIn(r['rows'][0]['answer']['text'], output)
            self.assertNotIn(d['sources'][0]['text'], output)

    def test_ranking_metrics_use_fixed_top_k_and_macro_denominator(self):
        q = dict(gold=[dict(source_id='a', start=0, end=2, relevance=3),
                       dict(source_id='b', start=0, end=2, relevance=1)])
        hits = [dict(source_id='x', start=0, end=2), dict(source_id='b', start=0, end=2)]
        hits += [dict(source_id='x', start=0, end=2)]*3
        hits += [dict(source_id='a', start=0, end=2)]
        score = retrieval(q, hits)
        self.assertEqual(score['recall_at_5'], .5)
        self.assertEqual(score['mrr_at_10'], .5)
        expected = (1/math.log2(3) + 7/math.log2(7))/(7 + 1/math.log2(3))
        self.assertAlmostEqual(score['ndcg_at_10'], expected)

    def test_all_failed_has_no_quality_metric_instead_of_fabricated_zero_accuracy(self):
        d, r = fixture()
        for row in r['rows']:
            row.update(status=504, valid_response=False, failure_kind='timeout', answer=None, review=None, results=[])
        report = evaluate(d, r)
        self.assertIsNone(report['retrieval']['recall_at_5'])
        self.assertEqual(report['retrieval']['service_effective_recall_at_5'], 0)
        self.assertEqual(report['answers']['correct_refusals'], 0)

    def test_paired_bootstrap_requires_same_frozen_population(self):
        d, r = fixture(); baseline = evaluate(d, r); candidate = copy.deepcopy(baseline)
        for row in candidate['per_question']: row['duration_ms'] -= 250
        interval = paired_interval(baseline, candidate, 'duration_ms', resamples=200)
        self.assertEqual(interval['lower95'], -250)
        self.assertEqual(interval['upper95'], -250)
        candidate['per_question'][0]['mrr'] = .5
        rank_interval = paired_interval(baseline, candidate, 'mrr', resamples=200)
        self.assertEqual(rank_interval['pairs'], 1)
        self.assertEqual(rank_interval['mean_delta'], -.5)
        candidate['batch_id'] = 'a-different-day'
        with self.assertRaises(InvalidEvidence): paired_interval(baseline, candidate, 'duration_ms')
        candidate['batch_id'] = baseline['batch_id']
        candidate['per_question'].pop()
        with self.assertRaises(InvalidEvidence): paired_interval(baseline, candidate, 'duration_ms')


if __name__ == '__main__':
    unittest.main()
